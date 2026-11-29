package engine

import (
	"encoding/json"
	"regexp"
	"strings"
)

// maxRedactInputLen caps the input size processed by redactArgs.
// truncate(512) happens AFTER redaction in audit_helpers.go, so 2KB is generous
// enough to avoid cutting tokens while preventing regex from running on 50KB+ payloads.
const maxRedactInputLen = 2048

// redactArgs sanitizes tool call arguments before they are stored in audit events.
// Removes credential values while preserving command structure so analysts can
// understand what was executed without seeing actual secrets.
//
// Three-tier approach (applied sequentially, input capped at maxRedactInputLen bytes):
//  1. JSON keys: parses structured args, redacts values of sensitive keys.
//     For shell tools, also applies command regex on "command"/"script"/"cmd" fields
//     during the same JSON walk (single parse).
//  2. Structural: detects secrets by shape (JWTs, PEM blocks, provider prefixes,
//     connection URIs) — runs on ALL tool types. Uses hint-based short-circuit
//     to skip regex when the fast substring check fails.
//  3. Command: for shell/bash tools with non-JSON input, applies regex to redact
//     inline secrets in raw command strings.
//
// Performance: ~50 compiled regex with hint short-circuit on ≤2KB = ~0.2ms worst case.
func redactArgs(toolName, args string) string {
	if args == "" {
		return args
	}

	// Cap input size to bound regex cost.
	if len(args) > maxRedactInputLen {
		args = args[:maxRedactInputLen]
	}

	shell := isShellTool(toolName)

	// Tier 1 (+Tier 3 for shell): single JSON parse handles key redaction and command redaction.
	args = redactJSON(args, shell)

	// Tier 2: structural patterns (all tool types) with hint-based short-circuit.
	args = redactStructural(args)

	return args
}

// ═════════════════════════════════════════════════════════════════════════════
// Tier 1 — JSON key-based redaction (merged with Tier 3 for shell tools)
// ═════════════════════════════════════════════════════════════════════════════

// sensitiveKeys are JSON keys whose VALUES should be replaced.
// Matched case-insensitively.
var sensitiveKeys = map[string]bool{
	// Generic
	"password": true, "passwd": true, "pwd": true,
	"secret": true, "token": true, "auth_token": true,
	"api_key": true, "apikey": true, "api-key": true,
	"api_secret": true, "app_secret": true,
	"authorization": true, "auth": true,
	"credential": true, "credentials": true,
	"private_key": true, "privatekey": true, "private_key_id": true,
	"access_key": true, "accesskey": true,
	"secret_key": true, "secretkey": true,
	"client_secret": true, "clientsecret": true,
	"consumer_secret": true,
	"signing_key": true, "signing_secret": true,
	"encryption_key": true, "master_key": true,
	"session_secret": true, "cookie_secret": true,
	"connection_string": true, "connectionstring": true,
	"passphrase": true, "pin": true,

	// Cloud — AWS
	"aws_secret_access_key": true, "aws_session_token": true,
	"aws_security_token": true, "secret_access_key": true,
	"secretaccesskey": true,

	// Cloud — Azure
	"azure_client_secret": true, "accountkey": true,
	"azure_storage_key": true, "sharedaccesskey": true,
	"azure_refresh_token": true,

	// Cloud — GCP
	"gcp_service_account_key": true,

	// OAuth / OIDC
	"access_token": true, "refresh_token": true, "id_token": true,
	"code_verifier": true,

	// Database
	"db_password": true, "database_password": true,
	"master_password": true, "masteruserpassword": true,
	"rds_password": true, "redis_password": true,
	"mongo_password": true, "oracle_password": true,
	"postgres_password": true, "mysql_password": true,
	"sasl_password": true, "sasl.password": true,

	// SaaS / CI-CD
	"slack_token": true, "slack_bot_token": true, "slack_signing_secret": true,
	"github_token": true, "gitlab_token": true, "npm_token": true,
	"jira_token": true, "jira_api_token": true,
	"atlassian_token": true, "confluence_token": true,
	"bitbucket_password": true,
	"sendgrid_api_key": true, "twilio_auth_token": true,
	"openai_api_key": true, "anthropic_api_key": true,
	"databricks_token": true, "dynatrace_token": true,
	"datadog_api_key": true, "sentry_dsn": true,
	"vault_token": true, "sonar_token": true, "snyk_token": true,
	"grafana_api_key": true, "splunk_hec_token": true,
	"docker_password": true,

	// Webhook / Signature
	"webhook_secret": true, "webhook_signing_secret": true,

	// JWT / Session
	"jwt_secret": true, "jwt_signing_key": true,
	"nextauth_secret": true, "app_key": true,
	"secret_key_base": true,
}

// commandFieldKeys are JSON keys that contain shell commands (Tier 3 targets).
var commandFieldKeys = map[string]bool{
	"command": true, "script": true, "cmd": true,
}

const redactedPlaceholder = "***REDACTED***"

// cmdRedactKeepGroup is the replacement template for command-level regex:
// keeps the first capture group (context) and replaces the secret with ***.
const cmdRedactKeepGroup = "${1}***"

// redactJSON handles Tier 1 (key-based) and Tier 3 (command field) in a single
// JSON parse. If the input is not valid JSON, falls back to raw command redaction
// for shell tools.
func redactJSON(args string, shell bool) string {
	trimmed := strings.TrimSpace(args)
	if len(trimmed) == 0 || (trimmed[0] != '{' && trimmed[0] != '[') {
		if shell {
			return applyCommandRegex(args)
		}
		return args
	}

	var parsed interface{}
	if err := json.Unmarshal([]byte(args), &parsed); err != nil {
		if shell {
			return applyCommandRegex(args)
		}
		return args
	}

	changed := false
	redacted := redactValue(parsed, shell, &changed)

	if !changed {
		return args // skip Marshal entirely — nothing to redact
	}

	out, err := json.Marshal(redacted)
	if err != nil {
		return args
	}
	return string(out)
}

func redactValue(v interface{}, shell bool, changed *bool) interface{} {
	switch val := v.(type) {
	case map[string]interface{}:
		result := make(map[string]interface{}, len(val))
		for k, child := range val {
			result[k] = redactMapEntry(k, child, shell, changed)
		}
		return result
	case []interface{}:
		result := make([]interface{}, len(val))
		for i, child := range val {
			result[i] = redactValue(child, shell, changed)
		}
		return result
	default:
		return v
	}
}

func redactMapEntry(key string, value interface{}, shell bool, changed *bool) interface{} {
	lower := strings.ToLower(key)

	switch {
	case sensitiveKeys[lower]:
		*changed = true
		return redactedPlaceholder

	case shell && commandFieldKeys[lower]:
		str, ok := value.(string)
		if !ok {
			return redactValue(value, shell, changed)
		}
		r := applyCommandRegex(str)
		if r != str {
			*changed = true
			return r
		}
		return value

	default:
		return redactValue(value, shell, changed)
	}
}

// ═════════════════════════════════════════════════════════════════════════════
// Tier 2 — Structural redaction (all tool types)
// ═════════════════════════════════════════════════════════════════════════════

var structuralPatterns = compileStructural()

type redactPattern struct {
	hint string
	re   *regexp.Regexp
	repl string
}

func compileStructural() []redactPattern {
	defs := []struct {
		hint    string
		pattern string
		repl    string
	}{
		// JWT
		{"eyJ", `(eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+)`, redactedPlaceholder},

		// PEM private keys
		{"PRIVATE KEY", `(-----BEGIN[A-Z ]*PRIVATE KEY-----)[^-]*(-----END[A-Z ]*PRIVATE KEY-----)`, "${1}" + redactedPlaceholder + "${2}"},
		{"MII", `\b(MII[A-Za-z][A-Za-z0-9+/=]{20,})\b`, redactedPlaceholder},

		// Connection URIs
		{"://", `(?i)((?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis(?:s)?|amqps?|nats|cockroachdb|clickhouse|mssql|sqlserver|ftp|ftps):\/\/[^:\/\s]*:)([^@\s"']+)(@)`, "${1}" + redactedPlaceholder + "${3}"},
		{"://", `(?i)(https?:\/\/[^:\/\s]+:)([^@\s"']{4,})(@[^\s"']+)`, "${1}" + redactedPlaceholder + "${3}"},

		// AWS
		{"", `(?i)\b((?:AKIA|ABIA|ACCA|AIDA|AROA|AIPA|ANPA|ANVA|ASIA)[A-Z0-9]{12,})\b`, redactedPlaceholder},
		{"X-Amz-", `(?i)(X-Amz-Credential=)([^&\s"']+)`, "${1}" + redactedPlaceholder},
		{"X-Amz-", `(?i)(X-Amz-Signature=)([a-f0-9]{64})`, "${1}" + redactedPlaceholder},
		{"X-Amz-", `(?i)(X-Amz-Security-Token=)([^&\s"']+)`, "${1}" + redactedPlaceholder},

		// Azure
		{"sig=", `(?i)([?&]sig=)([A-Za-z0-9%+/=]{20,})`, "${1}" + redactedPlaceholder},
		{"sig=", `(?i)(\\u0026sig=)([A-Za-z0-9%+/=]{20,})`, "${1}" + redactedPlaceholder},
		{"AccountKey", `(?i)((?:AccountKey|StorageAccountKey)\s*[:=]\s*"?)([A-Za-z0-9+/]{40,}={0,2})`, "${1}" + redactedPlaceholder},

		// GCP
		{"AIza", `(?i)\b(AIza[A-Za-z0-9_-]{35})\b`, redactedPlaceholder},
		{"ya29.", `(?i)\b(ya29\.[A-Za-z0-9_-]{50,})\b`, redactedPlaceholder},

		// GitHub tokens
		{"gh", `(?i)\b(gh[posr]_[A-Za-z0-9]{36})\b`, redactedPlaceholder},
		{"github_pat_", `(?i)\b(github_pat_[A-Za-z0-9_]{22,})\b`, redactedPlaceholder},

		// GitLab
		{"glpat-", `(?i)\b(glpat-[A-Za-z0-9_-]{20,})\b`, redactedPlaceholder},

		// Slack
		{"xox", `(?i)\b(xox[bpare]-[0-9A-Za-z_-]{10,})\b`, redactedPlaceholder},
		{"hooks.slack.com", `(?i)(https://hooks\.slack\.com/services/T[A-Z0-9]+/B[A-Z0-9]+/[A-Za-z0-9]+)`, redactedPlaceholder},

		// Stripe
		{"_live_", `(?i)\b((?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{20,})\b`, redactedPlaceholder},

		// SendGrid
		{"SG.", `(?i)\b(SG\.[A-Za-z0-9_-]{22,}\.[A-Za-z0-9_-]{22,})\b`, redactedPlaceholder},

		// OpenAI
		{"sk-proj-", `(?i)\b(sk-proj-[A-Za-z0-9_-]{40,})\b`, redactedPlaceholder},
		{"T3BlbkFJ", `(?i)\b(sk-[A-Za-z0-9]{20,}T3BlbkFJ[A-Za-z0-9]{20,})\b`, redactedPlaceholder},

		// Anthropic
		{"sk-ant-", `(?i)\b(sk-ant-[A-Za-z0-9_-]{40,})\b`, redactedPlaceholder},

		// Hugging Face
		{"hf_", `(?i)\b(hf_[A-Za-z0-9]{34})\b`, redactedPlaceholder},

		// Twilio
		{"AC", `(?i)\b(AC[a-f0-9]{32})\b`, redactedPlaceholder},

		// Databricks
		{"dapi", `(?i)\b(dapi[a-f0-9]{32,})\b`, redactedPlaceholder},

		// Dynatrace
		{"dt0", `(?i)\b(dt0[csa]\d{2}\.[A-Za-z0-9]{6,}\.[A-Za-z0-9]{20,})\b`, redactedPlaceholder},

		// HashiCorp Vault
		{"hvs.", `(?i)\b(hvs\.[A-Za-z0-9_-]{24,})\b`, redactedPlaceholder},

		// NPM
		{"npm_", `(?i)\b(npm_[A-Za-z0-9]{36})\b`, redactedPlaceholder},

		// SonarQube
		{"sq", `(?i)\b(sq[up]_[A-Za-z0-9]{40})\b`, redactedPlaceholder},

		// Terraform Cloud
		{"atlasv1-", `(?i)\b(atlasv1-[A-Za-z0-9]{40,})\b`, redactedPlaceholder},

		// Bitbucket
		{"ATBB", `(?i)\b(ATBB[A-Za-z0-9]{32,})\b`, redactedPlaceholder},

		// Atlassian
		{"ATATT3xFfGF", `(?i)\b(ATATT3xFfGF[A-Za-z0-9_-]{40,})\b`, redactedPlaceholder},

		// Cloudflare
		{"cf", `(?i)\b(cf[a-z0-9_-]*_[A-Za-z0-9_-]{37,})\b`, redactedPlaceholder},

		// Groq
		{"gsk_", `(?i)\b(gsk_[A-Za-z0-9]{50,})\b`, redactedPlaceholder},

		// Grafana
		{"glc_", `(?i)\b(glc_[A-Za-z0-9+/=]{32,})\b`, redactedPlaceholder},
		{"glsa_", `(?i)\b(glsa_[A-Za-z0-9]{32}_[A-Fa-f0-9]{8})\b`, redactedPlaceholder},

		// New Relic
		{"NRAK-", `(?i)\b(NRAK-[A-Z0-9]{27})\b`, redactedPlaceholder},

		// Postman
		{"PMAK-", `(?i)\b(PMAK-[A-Za-z0-9]{24}-[A-Za-z0-9]{34})\b`, redactedPlaceholder},

		// Linear
		{"lin_api_", `(?i)\b(lin_api_[A-Za-z0-9]{40,})\b`, redactedPlaceholder},

		// SQL Server Password=
		{"", `(?i)((?:Password|Pwd)\s*=\s*)(?:\\?"([^"\\]*)\\?"|([^;\s"']+))`, "${1}" + redactedPlaceholder},

		// Webhook signatures
		{"X-Hub-Signature", `(?i)(X-Hub-Signature(?:-256)?:\s*(?:sha256=|sha1=)?)([A-Za-z0-9+/=]{40,})`, "${1}" + redactedPlaceholder},
		{"X-Slack-Signature", `(?i)(X-Slack-Signature:\s*v0=)([A-Za-z0-9+/=]{40,})`, "${1}" + redactedPlaceholder},
		{"X-Twilio-Signature", `(?i)(X-Twilio-Signature:\s*)([A-Za-z0-9+/=]{20,})`, "${1}" + redactedPlaceholder},
		{"Stripe-Signature", `(?i)(Stripe-Signature:\s*)([^\s"'\\]+)`, "${1}" + redactedPlaceholder},

		// Embedded JSON strings with sensitive keys
		{"", `(?i)(\\?"(?:aws_secret_access_key|secret_access_key|client_secret|app_secret|consumer_secret|private_key|signing_key|encryption_key|master_key)\\?"\s*:\s*\\?")([^"\\]+)`, "${1}" + redactedPlaceholder},

		// Terraform sensitive output
		{"sensitive", `(?i)(\\?"sensitive\\?"\s*:\s*true\s*,\s*\\?"value\\?"\s*:\s*\\?")([^"\\]+)`, "${1}" + redactedPlaceholder},
	}

	patterns := make([]redactPattern, 0, len(defs))
	for _, d := range defs {
		patterns = append(patterns, redactPattern{
			hint: d.hint,
			re:   regexp.MustCompile(d.pattern),
			repl: d.repl,
		})
	}
	return patterns
}

func redactStructural(args string) string {
	result := args
	for _, p := range structuralPatterns {
		if p.hint != "" && !strings.Contains(result, p.hint) {
			continue
		}
		result = p.re.ReplaceAllString(result, p.repl)
	}
	return result
}

// ═════════════════════════════════════════════════════════════════════════════
// Tier 3 — Command redaction (shell/bash only)
// ═════════════════════════════════════════════════════════════════════════════

var sensitiveEnvNames = []string{
	"PASSWORD", "PASSWD", "SECRET", "TOKEN",
	"API_KEY", "APIKEY", "ACCESS_KEY", "PRIVATE_KEY",
	"CLIENT_SECRET", "CREDENTIALS?", "CONNECTION_STRING",
	"AUTH_TOKEN", "SIGNING_KEY", "ENCRYPTION_KEY", "MASTER_KEY",
	"JWT_SECRET", "SESSION_SECRET", "WEBHOOK_SECRET",
	"SMTP_PASS", "SSH_KEY",
	"VAULT_TOKEN", "GITHUB_TOKEN", "GITLAB_TOKEN", "NPM_TOKEN",
	"DOCKER_PASSWORD", "REGISTRY_PASSWORD",
	"SONAR_TOKEN", "SENTRY_DSN",
	"SLACK_TOKEN", "SLACK_BOT_TOKEN", "SLACK_SIGNING_SECRET",
	"TWILIO_AUTH_TOKEN", "SENDGRID_API_KEY",
	"AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN",
	"AZURE_CLIENT_SECRET", "AZURE_STORAGE_KEY",
	"DATABRICKS_TOKEN", "DYNATRACE_TOKEN", "DATADOG_API_KEY",
	"ANTHROPIC_API_KEY", "OPENAI_API_KEY",
	"REDIS_PASSWORD", "REDIS_AUTH", "ORACLE_PASSWORD",
	"KAFKA_SASL_PASSWORD",
}

var sensitiveEnvAlt = strings.Join(sensitiveEnvNames, "|")

var (
	reUserPass       = regexp.MustCompile(`(-u\s+\S+?:)(\S+)`)
	reCurlUser       = regexp.MustCompile(`(--user\s+["']?)([^"'\s]+:[^"'\s]+)["']?`)
	reDashP          = regexp.MustCompile(`(?:^|\s)(-p\s?)(['"]\S+?['"]|\S+)`)
	rePasswordFlag   = regexp.MustCompile(`(--password[=\s]+)(['"]\S+?['"]|\S+)`)
	reEnvSecret      = regexp.MustCompile(`(?i)\b([A-Z_]*(` + sensitiveEnvAlt + `)[A-Z_]*)=([^\s'";]+|'[^']*'|"[^"]*")`)
	rePSEnvSecret    = regexp.MustCompile(`(?i)\$env:([A-Z_]*(` + sensitiveEnvAlt + `)[A-Z_]*)\s*=\s*("(?:[^"\\]|\\.)*"|'[^']*'|\S+)`)
	reAuthHeader     = regexp.MustCompile(`(?i)(Authorization:\s*(?:Bearer|Basic|Token|Digest|NTLM|Negotiate|Api-Token)\s+)(\S+)`)
	rePSAuthAssign   = regexp.MustCompile(`(?i)(["']?Authorization["']?\s*=\s*["']?(?:Bearer|Basic|Token|Digest|Api-Token)\s+)([^"'\s;]+)`)
	reCustomAuth     = regexp.MustCompile(`(?i)((?:X-Auth-Token|X-API-Token|X-Access-Token|X-Session-Token|X-API-Key|X-Api-Key|X-Apikey)\s*:\s*)(\S+)`)
	reHeaderFlag     = regexp.MustCompile(`(?i)(-H\s+['"](?:Authorization|X-Auth-Token|X-API-Key|X-Api-Key):\s*(?:Bearer|Basic|Token|Api-Token)?\s*)([^'"]+)(['"])`)
	reSSHPass        = regexp.MustCompile(`(?i)(sshpass\s+-p\s*["']?)([^\s"']+)["']?`)
	reWgetPass       = regexp.MustCompile(`(?i)(wget\s+.*--password\s*=?\s*["']?)([^\s"']+)["']?`)
	reJavaKeystore   = regexp.MustCompile(`(?i)(-(?:storepass|keypass|srcstorepass|deststorepass|srckeypass|destkeypass|passin|passout)\s+(?:pass:)?)([^\s"']+)`)
	reHelmSet        = regexp.MustCompile(`(?i)(--set\s+[\w.]*(?:password|secret|token|key)[\w.]*=)([^\s"']+)`)
	reKubectlSecret  = regexp.MustCompile(`(?i)(kubectl\s+create\s+secret\s+.*--from-literal=[\w.-]*=)([^\s"']+)`)
	reDockerEnv      = regexp.MustCompile(`(?i)((?:-e|--env)\s+[\w]*(?:PASSWORD|SECRET|TOKEN|KEY|CREDENTIAL|AUTH)[\w]*=)([^\s"]+)`)
	rePSHashAssign   = regexp.MustCompile(`(?i)\b((?:password|passwd|pwd|secret|token|api_key|apikey|access_key|private_key|client_secret|consumer_secret|signing_key|encryption_key|master_key|jwt_secret|session_secret|webhook_secret|totp_secret|db_password|database_password|redis_password|auth_token|refresh_token|app_secret|app_key|secret_key_base|connection_string)\s*=\s*)(?:\\?"([^\\]*(?:\\.[^\\]*)*)\\?"|'([^']*)')`)
)

func applyCommandRegex(cmd string) string {
	result := cmd

	result = reUserPass.ReplaceAllString(result, cmdRedactKeepGroup)
	result = reCurlUser.ReplaceAllString(result, cmdRedactKeepGroup)
	result = rePasswordFlag.ReplaceAllString(result, cmdRedactKeepGroup)

	result = reDashP.ReplaceAllStringFunc(result, func(match string) string {
		parts := reDashP.FindStringSubmatch(match)
		if len(parts) >= 3 {
			val := strings.Trim(parts[2], "'\"")
			if isAllDigits(val) {
				return match
			}
		}
		return reDashP.ReplaceAllString(match, cmdRedactKeepGroup)
	})

	result = reSSHPass.ReplaceAllString(result, cmdRedactKeepGroup)
	result = reWgetPass.ReplaceAllString(result, cmdRedactKeepGroup)
	result = reJavaKeystore.ReplaceAllString(result, cmdRedactKeepGroup)

	result = reEnvSecret.ReplaceAllString(result, "${1}=***")
	result = rePSEnvSecret.ReplaceAllString(result, "$$env:${1} = ***")

	result = reAuthHeader.ReplaceAllString(result, cmdRedactKeepGroup)
	result = rePSAuthAssign.ReplaceAllString(result, cmdRedactKeepGroup)
	result = reCustomAuth.ReplaceAllString(result, cmdRedactKeepGroup)
	result = reHeaderFlag.ReplaceAllString(result, cmdRedactKeepGroup+"${3}")

	result = reHelmSet.ReplaceAllString(result, cmdRedactKeepGroup)
	result = reKubectlSecret.ReplaceAllString(result, cmdRedactKeepGroup)
	result = reDockerEnv.ReplaceAllString(result, cmdRedactKeepGroup)

	result = rePSHashAssign.ReplaceAllString(result, cmdRedactKeepGroup)

	return result
}

// ═════════════════════════════════════════════════════════════════════════════
// Helpers
// ═════════════════════════════════════════════════════════════════════════════

func isShellTool(name string) bool {
	return name == "bash" || name == "shell"
}

func isAllDigits(s string) bool {
	if s == "" {
		return false
	}
	for _, c := range s {
		if c < '0' || c > '9' {
			return false
		}
	}
	return true
}
