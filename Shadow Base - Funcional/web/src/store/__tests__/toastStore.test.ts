import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useToastStore } from '@/store/toastStore';

describe('toastStore', () => {
  beforeEach(() => {
    // Reset store state
    useToastStore.setState({ toasts: [] });
    vi.useFakeTimers();
    // crypto.randomUUID is available in Node 19+
    // If not, mock it:
    if (!globalThis.crypto?.randomUUID) {
      vi.stubGlobal('crypto', { randomUUID: () => `uuid-${Math.random().toString(36).slice(2)}` });
    }
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('starts with empty toasts', () => {
    expect(useToastStore.getState().toasts).toEqual([]);
  });

  it('addToast adds a toast with generated id', () => {
    useToastStore.getState().addToast({ message: 'Hello', type: 'success' });
    const toasts = useToastStore.getState().toasts;
    expect(toasts).toHaveLength(1);
    expect(toasts[0].message).toBe('Hello');
    expect(toasts[0].type).toBe('success');
    expect(toasts[0].id).toBeTruthy();
  });

  it('addToast adds multiple toasts', () => {
    useToastStore.getState().addToast({ message: 'First', type: 'info' });
    useToastStore.getState().addToast({ message: 'Second', type: 'error' });
    expect(useToastStore.getState().toasts).toHaveLength(2);
  });

  it('toast auto-removes after default duration (5000ms)', () => {
    useToastStore.getState().addToast({ message: 'Temporary', type: 'info' });
    expect(useToastStore.getState().toasts).toHaveLength(1);

    vi.advanceTimersByTime(4999);
    expect(useToastStore.getState().toasts).toHaveLength(1);

    vi.advanceTimersByTime(1);
    expect(useToastStore.getState().toasts).toHaveLength(0);
  });

  it('toast auto-removes after custom duration', () => {
    useToastStore.getState().addToast({ message: 'Quick', type: 'warning', duration: 2000 });
    expect(useToastStore.getState().toasts).toHaveLength(1);

    vi.advanceTimersByTime(2000);
    expect(useToastStore.getState().toasts).toHaveLength(0);
  });

  it('removeToast removes a specific toast by id', () => {
    useToastStore.getState().addToast({ message: 'A', type: 'info' });
    useToastStore.getState().addToast({ message: 'B', type: 'error' });
    const toasts = useToastStore.getState().toasts;
    const idToRemove = toasts[0].id;

    useToastStore.getState().removeToast(idToRemove);
    const remaining = useToastStore.getState().toasts;
    expect(remaining).toHaveLength(1);
    expect(remaining[0].message).toBe('B');
  });

  it('removeToast with non-existent id does nothing', () => {
    useToastStore.getState().addToast({ message: 'Only', type: 'success' });
    useToastStore.getState().removeToast('non-existent-id');
    expect(useToastStore.getState().toasts).toHaveLength(1);
  });

  it('each toast gets a unique id', () => {
    useToastStore.getState().addToast({ message: 'A', type: 'info' });
    useToastStore.getState().addToast({ message: 'B', type: 'info' });
    const [a, b] = useToastStore.getState().toasts;
    expect(a.id).not.toBe(b.id);
  });
});
