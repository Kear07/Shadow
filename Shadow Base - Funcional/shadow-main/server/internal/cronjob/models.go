package cronjob

import "time"

// RunStatus categorizes the outcome of a cronjob execution.
type RunStatus string

const (
	StatusRunning   RunStatus = "running"
	StatusCompleted RunStatus = "completed"
	StatusError     RunStatus = "error"
	StatusTimeout   RunStatus = "timeout"
	StatusSkipped   RunStatus = "skipped"
)

// Cronjob represents a scheduled agent task.
type Cronjob struct {
	ID           string    `json:"id"`
	Name         string    `json:"name"`
	AgentID      string    `json:"agentId"`
	Prompt       string    `json:"prompt"`
	Schedule     string    `json:"schedule"`
	Timezone     string    `json:"timezone"`
	Enabled      bool      `json:"enabled"`
	Model        string    `json:"model,omitempty"`
	MaxDurationS int       `json:"maxDurationS"`
	CreatedAt    time.Time `json:"createdAt"`
	UpdatedAt    time.Time `json:"updatedAt"`
}

// Run represents a single execution of a cronjob.
type Run struct {
	ID            string    `json:"id"`
	CronjobID     string    `json:"cronjobId"`
	SessionID     string    `json:"sessionId,omitempty"`
	Status        RunStatus `json:"status"`
	SkipReason    string    `json:"skipReason,omitempty"`
	ResultSummary string    `json:"resultSummary,omitempty"`
	TokensInput   int       `json:"tokensInput"`
	TokensOutput  int       `json:"tokensOutput"`
	DurationMs    int64     `json:"durationMs"`
	StartedAt     time.Time `json:"startedAt"`
	FinishedAt    *time.Time `json:"finishedAt,omitempty"`
}

// Status is the aggregate view returned by the API, enriching the
// cronjob with its most recent run and the next scheduled execution.
type Status struct {
	Cronjob
	AgentName  string     `json:"agentName,omitempty"`
	AgentEmoji string     `json:"agentEmoji,omitempty"`
	LastRun    *Run       `json:"lastRun,omitempty"`
	NextRun    *time.Time `json:"nextRun,omitempty"`
}
