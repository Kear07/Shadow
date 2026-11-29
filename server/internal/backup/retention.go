package backup

import (
	"context"
	"log/slog"
	"sort"
	"time"
)

// ApplyRetention enforces the rolling retention policy:
//   - Keep only the latest backup per day.
//   - Keep only the last RetentionDays days (today + 3 previous).
//   - Delete everything else.
//
// Returns the number of backups deleted. Individual delete errors are logged
// but do not fail the operation.
func ApplyRetention(ctx context.Context, storage CloudStorage, entries []BackupEntry) int {
	if len(entries) <= 1 {
		return 0
	}

	toDelete := selectRetentionDeletions(entries)
	if len(toDelete) == 0 {
		return 0
	}

	deleted := 0
	for _, id := range toDelete {
		if err := storage.Delete(ctx, id); err != nil {
			slog.Warn("retention: delete failed", "id", id, "err", err)
			continue
		}
		deleted++
	}

	slog.Info("retention: cleanup complete", "deleted", deleted, "total", len(entries))
	return deleted
}

// selectRetentionDeletions groups entries by day and returns the IDs of
// entries that should be deleted (old days + duplicates within a day).
func selectRetentionDeletions(entries []BackupEntry) []string {
	cutoffDay := time.Now().UTC().AddDate(0, 0, -(RetentionDays - 1)).Format(time.DateOnly)

	byDay := make(map[string][]BackupEntry)
	for _, e := range entries {
		day := e.Day
		if day == "" {
			day = e.CreatedAt.Format(time.DateOnly)
		}
		byDay[day] = append(byDay[day], e)
	}

	var toDelete []string
	for day, dayEntries := range byDay {
		if day < cutoffDay {
			for _, e := range dayEntries {
				toDelete = append(toDelete, e.ID)
			}
			continue
		}
		if len(dayEntries) <= 1 {
			continue
		}
		// Keep newest, delete the rest.
		sort.Slice(dayEntries, func(i, j int) bool {
			return dayEntries[i].CreatedAt.After(dayEntries[j].CreatedAt)
		})
		for _, e := range dayEntries[1:] {
			toDelete = append(toDelete, e.ID)
		}
	}
	return toDelete
}
