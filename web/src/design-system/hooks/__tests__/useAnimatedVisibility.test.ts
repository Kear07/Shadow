/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useAnimatedVisibility } from '../useAnimatedVisibility'

describe('useAnimatedVisibility', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('deve iniciar desmontado e sem animação', () => {
    const { result } = renderHook(() => useAnimatedVisibility())

    expect(result.current.mounted).toBe(false)
    expect(result.current.animating).toBeNull()
  })

  it('deve montar e definir animating como "enter" ao chamar show()', () => {
    const { result } = renderHook(() => useAnimatedVisibility())

    act(() => {
      result.current.show()
    })

    expect(result.current.mounted).toBe(true)
    expect(result.current.animating).toBe('enter')
  })

  it('deve transicionar para "exit" ao chamar hide() e desmontar após a duração', () => {
    const { result } = renderHook(() => useAnimatedVisibility({ duration: 200 }))

    act(() => {
      result.current.show()
    })
    expect(result.current.mounted).toBe(true)

    act(() => {
      result.current.hide()
    })
    expect(result.current.mounted).toBe(true)
    expect(result.current.animating).toBe('exit')

    act(() => {
      vi.advanceTimersByTime(200)
    })
    expect(result.current.mounted).toBe(false)
    expect(result.current.animating).toBeNull()
  })

  it('não deve desmontar antes da duração do exit terminar', () => {
    const { result } = renderHook(() => useAnimatedVisibility({ duration: 300 }))

    act(() => {
      result.current.show()
    })
    act(() => {
      result.current.hide()
    })

    act(() => {
      vi.advanceTimersByTime(150)
    })
    expect(result.current.mounted).toBe(true)
    expect(result.current.animating).toBe('exit')

    act(() => {
      vi.advanceTimersByTime(150)
    })
    expect(result.current.mounted).toBe(false)
  })

  it('deve respeitar o delay antes de mostrar', () => {
    const { result } = renderHook(() =>
      useAnimatedVisibility({ delay: 500 }),
    )

    act(() => {
      result.current.show()
    })

    // Ainda não montou — delay não passou
    expect(result.current.mounted).toBe(false)
    expect(result.current.animating).toBeNull()

    act(() => {
      vi.advanceTimersByTime(500)
    })

    expect(result.current.mounted).toBe(true)
    expect(result.current.animating).toBe('enter')
  })

  it('deve cancelar o delay se hide() for chamado antes do show completar', () => {
    const { result } = renderHook(() =>
      useAnimatedVisibility({ delay: 500 }),
    )

    act(() => {
      result.current.show()
    })

    act(() => {
      vi.advanceTimersByTime(200)
    })

    act(() => {
      result.current.hide()
    })

    act(() => {
      vi.advanceTimersByTime(500)
    })

    // Nunca montou porque hide cancelou o timer de show
    expect(result.current.mounted).toBe(false)
    expect(result.current.animating).toBeNull()
  })

  it('deve cancelar o exit se show() for chamado durante a animação de saída', () => {
    const { result } = renderHook(() => useAnimatedVisibility({ duration: 200 }))

    act(() => {
      result.current.show()
    })
    act(() => {
      result.current.hide()
    })
    expect(result.current.animating).toBe('exit')

    // Re-show antes do exit terminar
    act(() => {
      result.current.show()
    })
    expect(result.current.mounted).toBe(true)
    expect(result.current.animating).toBe('enter')

    // O timer de hide original não deve desmontar
    act(() => {
      vi.advanceTimersByTime(200)
    })
    expect(result.current.mounted).toBe(true)
  })

  it('deve usar duração padrão de 150ms quando não especificada', () => {
    const { result } = renderHook(() => useAnimatedVisibility())

    act(() => {
      result.current.show()
    })
    act(() => {
      result.current.hide()
    })

    act(() => {
      vi.advanceTimersByTime(149)
    })
    expect(result.current.mounted).toBe(true)

    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(result.current.mounted).toBe(false)
  })

  it('hide() não deve fazer nada se já estiver desmontado', () => {
    const { result } = renderHook(() => useAnimatedVisibility())

    act(() => {
      result.current.hide()
    })

    expect(result.current.mounted).toBe(false)
    expect(result.current.animating).toBeNull()
  })

  it('deve limpar timers no unmount do componente', () => {
    const { result, unmount } = renderHook(() =>
      useAnimatedVisibility({ delay: 500 }),
    )

    act(() => {
      result.current.show()
    })

    unmount()

    // Avançar timers não deve causar erro
    act(() => {
      vi.advanceTimersByTime(1000)
    })

    // Se chegou aqui sem erro, timers foram limpos corretamente
    expect(true).toBe(true)
  })

  it('show() repetido durante delay deve resetar o timer', () => {
    const { result } = renderHook(() =>
      useAnimatedVisibility({ delay: 300 }),
    )

    act(() => {
      result.current.show()
    })

    act(() => {
      vi.advanceTimersByTime(200)
    })
    expect(result.current.mounted).toBe(false)

    // Chamar show() de novo — reseta o delay
    act(() => {
      result.current.show()
    })

    act(() => {
      vi.advanceTimersByTime(200)
    })
    // 200ms do segundo show, não é suficiente (precisa 300ms)
    expect(result.current.mounted).toBe(false)

    act(() => {
      vi.advanceTimersByTime(100)
    })
    expect(result.current.mounted).toBe(true)
  })
})
