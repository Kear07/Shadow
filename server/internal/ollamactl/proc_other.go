//go:build !windows

package ollamactl

import "os/exec"

func setSysProcAttr(_ *exec.Cmd) {}
