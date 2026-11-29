package tool

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/google/uuid"
)

// QuestionAsker is the interface for asking questions and waiting for replies.
// The returned channel sends a single value: a JSON object with "answers" ([]any)
// and "rejected" (bool) fields.
type QuestionAsker interface {
	AskQuestion(requestID string, directory string) <-chan QuestionReply
	// Cancel removes a pending question without sending a reply.
	// Called on timeout/cancellation to clean up the pending map and prevent
	// memory leaks and stale replies to expired questions.
	Cancel(requestID string)
}

// QuestionReply is the response to a pending question.
type QuestionReply struct {
	Answers  []any
	Rejected bool
}

// SSEBroadcaster is the interface for emitting SSE events.
// Implemented by api.SSEHub.
type SSEBroadcaster interface {
	BroadcastRaw(directory string, event any)
}

// QuestionTool allows the LLM to ask the user questions and wait for responses.
type QuestionTool struct {
	asker       QuestionAsker
	broadcaster SSEBroadcaster
}

// NewQuestionTool creates a new QuestionTool with the given dependencies.
func NewQuestionTool(asker QuestionAsker, broadcaster SSEBroadcaster) *QuestionTool {
	return &QuestionTool{
		asker:       asker,
		broadcaster: broadcaster,
	}
}

type questionParams struct {
	Question string           `json:"question"`
	Header   string           `json:"header,omitempty"` // Short label (max 30 chars)
	Options  []questionOption `json:"options,omitempty"`
	Multiple bool             `json:"multiple,omitempty"`
	Custom   *bool            `json:"custom,omitempty"` // default true
}

type questionOption struct {
	Label       string `json:"label"`
	Description string `json:"description,omitempty"`
}

func (t *QuestionTool) Name() string { return "question" }

func (t *QuestionTool) Description() string {
	return `Ask the user a question and wait for their response. Use this when you need clarification, confirmation, or input from the user before proceeding.

Usage notes:
- Provide clear, concise questions
- Include options when there are specific choices to select from
- Set multiple=true to allow selecting more than one option
- By default, users can type a custom answer; set custom=false to restrict to provided options only
- The tool will block until the user responds (timeout: 5 minutes)`
}

func (t *QuestionTool) Parameters() json.RawMessage {
	return json.RawMessage(`{
		"type": "object",
		"properties": {
			"question": {
				"type": "string",
				"description": "The question to ask the user"
			},
			"header": {
				"type": "string",
				"description": "Very short label (max 30 chars)"
			},
			"options": {
				"type": "array",
				"items": {
					"type": "object",
					"properties": {
						"label": {
							"type": "string",
							"description": "Short display text for this option"
						},
						"description": {
							"type": "string",
							"description": "Explanation of this choice"
						}
					},
					"required": ["label"]
				},
				"description": "Available choices for the user to select from"
			},
			"multiple": {
				"type": "boolean",
				"description": "Allow selecting multiple choices (default false)"
			},
			"custom": {
				"type": "boolean",
				"description": "Allow the user to type a custom answer (default true)"
			}
		},
		"required": ["question", "header"]
	}`)
}

const questionTimeout = 5 * time.Minute

func (t *QuestionTool) Execute(ctx context.Context, params json.RawMessage) (*Result, error) {
	var p questionParams
	if err := json.Unmarshal(params, &p); err != nil {
		return &Result{Error: "invalid parameters: " + err.Error()}, nil
	}

	if p.Question == "" {
		return &Result{Error: "question is required"}, nil
	}

	requestID := uuid.New().String()

	// Get directory from context (passed through engine)
	directory := DirectoryFromContext(ctx)

	// Register the question and get a reply channel
	replyCh := t.asker.AskQuestion(requestID, directory)

	// Emit SSE event so the frontend knows to show the question
	custom := true
	if p.Custom != nil {
		custom = *p.Custom
	}

	// Build options for SSE event
	options := make([]map[string]any, 0, len(p.Options))
	for _, opt := range p.Options {
		o := map[string]any{"label": opt.Label}
		if opt.Description != "" {
			o["description"] = opt.Description
		}
		options = append(options, o)
	}

	// Header defaults to a truncated version of the question if not provided.
	header := p.Header
	if header == "" {
		header = p.Question
		if len(header) > 30 {
			header = header[:27] + "..."
		}
	}

	// The frontend expects QuestionRequestEvent:
	//   { id: string, sessionID: string, questions: QuestionInfo[] }
	// where QuestionInfo = { question, header, options, multiple?, custom? }
	t.broadcaster.BroadcastRaw(directory, map[string]any{
		"type": "question.asked",
		"properties": map[string]any{
			"id":        requestID,
			"sessionID": SessionIDFromContext(ctx),
			"questions": []map[string]any{
				{
					"question": p.Question,
					"header":   header,
					"options":  options,
					"multiple": p.Multiple,
					"custom":   custom,
				},
			},
		},
	})

	// Wait for reply with timeout
	timeoutCtx, cancel := context.WithTimeout(ctx, questionTimeout)
	defer cancel()

	select {
	case reply := <-replyCh:
		if reply.Rejected {
			return &Result{Output: "[Question rejected by user]"}, nil
		}
		// Format the answers as a readable string
		answersJSON, _ := json.Marshal(reply.Answers)
		return &Result{Output: fmt.Sprintf("User answered: %s", string(answersJSON))}, nil

	case <-timeoutCtx.Done():
		// Clean up the pending map entry to prevent memory leaks and stale
		// replies. Without this, the entry stays in the map forever — late
		// replies would get 200 OK but the response is silently discarded
		// (nobody is listening on the channel anymore).
		t.asker.Cancel(requestID)

		if ctx.Err() != nil {
			return &Result{Error: "question cancelled"}, nil
		}
		return &Result{Error: "question timed out after 5 minutes"}, nil
	}
}
