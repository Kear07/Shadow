//go:build windows

package main

import (
	"os"
)

// shutdownSignals returns the OS signals to listen for graceful shutdown.
// On Windows: only os.Interrupt (Ctrl+C / GenerateConsoleCtrlEvent).
// SIGTERM does not exist on Windows — the process receives Ctrl+C or is terminated via TerminateProcess.
func shutdownSignals() []os.Signal {
	return []os.Signal{os.Interrupt}
}
