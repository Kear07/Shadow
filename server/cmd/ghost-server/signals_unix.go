//go:build !windows

package main

import (
	"os"
	"syscall"
)

// shutdownSignals returns the OS signals to listen for graceful shutdown.
// On Unix: SIGINT (Ctrl+C) + SIGTERM (kill/systemd).
func shutdownSignals() []os.Signal {
	return []os.Signal{syscall.SIGINT, syscall.SIGTERM}
}
