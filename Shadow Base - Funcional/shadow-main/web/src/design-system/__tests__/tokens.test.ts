/** @vitest-environment happy-dom */
import { describe, it, expect } from 'vitest'
import {
  fontSize,
  lineHeight,
  fontFamily,
  radius,
  zIndex,
  shadow,
  duration,
  easing,
  animation,
  colors,
} from '../tokens'

describe('Design System Tokens', () => {
  describe('fontSize', () => {
    it('deve ter as 6 escalas de tipografia (Tailwind v4 default)', () => {
      expect(Object.keys(fontSize)).toEqual([
        'xs', 'sm', 'base', 'lg', 'xl', '2xl',
      ])
    })

    it('todos os valores devem ser strings em rem', () => {
      for (const [key, value] of Object.entries(fontSize)) {
        expect(typeof value).toBe('string')
        expect(value.endsWith('rem')).toBe(true)
      }
    })

    it('deve ter a escala Tailwind v4 default', () => {
      expect(fontSize.xs).toBe('0.75rem')         // 12px
      expect(fontSize.sm).toBe('0.875rem')         // 14px
      expect(fontSize.base).toBe('1rem')           // 16px
      expect(fontSize.lg).toBe('1.125rem')         // 18px
      expect(fontSize.xl).toBe('1.25rem')          // 20px
      expect(fontSize['2xl']).toBe('1.5rem')       // 24px
    })
  })

  describe('lineHeight', () => {
    it('deve ter as mesmas keys que fontSize', () => {
      expect(Object.keys(lineHeight)).toEqual(Object.keys(fontSize))
    })

    it('todos os valores devem ser strings em rem', () => {
      for (const value of Object.values(lineHeight)) {
        expect(typeof value).toBe('string')
        expect(value.endsWith('rem')).toBe(true)
      }
    })
  })

  describe('fontFamily', () => {
    it('deve ter sans e mono como referências CSS var()', () => {
      expect(fontFamily.sans).toBe('var(--font-sans)')
      expect(fontFamily.mono).toBe('var(--font-mono)')
    })
  })

  describe('radius', () => {
    it('deve ter as 7 escalas de border-radius', () => {
      expect(Object.keys(radius)).toEqual([
        'xs', 'sm', 'md', 'lg', 'xl', '2xl', 'full',
      ])
    })

    it('todos os valores devem ser strings', () => {
      for (const value of Object.values(radius)) {
        expect(typeof value).toBe('string')
      }
    })

    it('full deve ser 9999px para pills', () => {
      expect(radius.full).toBe('9999px')
    })

    it('demais valores devem ser em rem', () => {
      const remKeys = ['xs', 'sm', 'md', 'lg', 'xl', '2xl'] as const
      for (const key of remKeys) {
        expect(radius[key].endsWith('rem')).toBe(true)
        expect(Number.parseFloat(radius[key])).toBeGreaterThan(0)
      }
    })
  })

  describe('zIndex', () => {
    it('deve ter as 8 camadas de z-index', () => {
      expect(Object.keys(zIndex)).toEqual([
        'base', 'raised', 'sticky', 'dropdown', 'overlay', 'modal', 'toast', 'tooltip',
      ])
    })

    it('todos os valores devem ser números', () => {
      for (const value of Object.values(zIndex)) {
        expect(typeof value).toBe('number')
      }
    })

    it('deve manter hierarquia crescente', () => {
      expect(zIndex.base).toBeLessThan(zIndex.raised)
      expect(zIndex.raised).toBeLessThan(zIndex.sticky)
      expect(zIndex.sticky).toBeLessThan(zIndex.dropdown)
      expect(zIndex.dropdown).toBeLessThan(zIndex.overlay)
      expect(zIndex.overlay).toBeLessThan(zIndex.modal)
      expect(zIndex.modal).toBeLessThan(zIndex.toast)
      expect(zIndex.toast).toBeLessThan(zIndex.tooltip)
    })

    it('base deve ser 0', () => {
      expect(zIndex.base).toBe(0)
    })
  })

  describe('shadow', () => {
    it('deve ter as escalas xs a xl mais as temáticas', () => {
      expect(Object.keys(shadow)).toEqual([
        'xs', 'sm', 'md', 'lg', 'xl', 'elevated', 'popover', 'glass', 'modal',
      ])
    })

    it('sombras estáticas devem ser box-shadow válidas (com rgba)', () => {
      const staticKeys = ['xs', 'sm', 'md', 'lg', 'xl'] as const
      for (const key of staticKeys) {
        expect(shadow[key]).toContain('rgba(')
      }
    })

    it('sombras temáticas devem referenciar CSS variables', () => {
      expect(shadow.elevated).toBe('var(--shadow-elevated)')
      expect(shadow.popover).toBe('var(--shadow-popover)')
      expect(shadow.glass).toBe('var(--shadow-glass)')
      expect(shadow.modal).toBe('var(--shadow-modal)')
    })
  })

  describe('duration', () => {
    it('deve ter fast, normal, slow, slower', () => {
      expect(Object.keys(duration)).toEqual(['fast', 'normal', 'slow', 'slower'])
    })

    it('todos os valores devem terminar em "ms"', () => {
      for (const value of Object.values(duration)) {
        expect(value).toMatch(/^\d+ms$/)
      }
    })

    it('deve manter ordem crescente de velocidade', () => {
      const toMs = (v: string) => Number.parseInt(v)
      expect(toMs(duration.fast)).toBeLessThan(toMs(duration.normal))
      expect(toMs(duration.normal)).toBeLessThan(toMs(duration.slow))
      expect(toMs(duration.slow)).toBeLessThan(toMs(duration.slower))
    })
  })

  describe('easing', () => {
    it('deve ter default, spring e exit', () => {
      expect(Object.keys(easing)).toEqual(['default', 'spring', 'exit'])
    })

    it('todos os valores devem ser cubic-bezier válidos', () => {
      for (const value of Object.values(easing)) {
        expect(value).toMatch(/^cubic-bezier\([\d., -]+\)$/)
      }
    })
  })

  describe('animation', () => {
    it('deve ter tooltip com enter e exit', () => {
      expect(animation.tooltip).toEqual({
        enter: 'animate-tooltip-in',
        exit: 'animate-tooltip-out',
      })
    })

    it('deve ter popover com enter e exit', () => {
      expect(animation.popover).toEqual({
        enter: 'animate-popover-in',
        exit: 'animate-popover-out',
      })
    })

    it('deve ter dialog com overlay e content enter/exit', () => {
      expect(animation.dialog.overlayEnter).toBe('dialog-overlay-enter')
      expect(animation.dialog.overlayExit).toBe('dialog-overlay-exit')
      expect(animation.dialog.contentEnter).toBe('dialog-content-enter')
      expect(animation.dialog.contentExit).toBe('dialog-content-exit')
    })

    it('deve ter toast com enter e exit', () => {
      expect(animation.toast).toEqual({
        enter: 'animate-toast-in',
        exit: 'animate-toast-out',
      })
    })

    it('fade deve ser uma string simples', () => {
      expect(typeof animation.fade).toBe('string')
      expect(animation.fade).toBe('animate-fade-in')
    })

    it('expand deve ter container, content e open', () => {
      expect(animation.expand).toEqual({
        container: 'ds-expand',
        content: 'ds-expand-content',
        open: 'ds-expand-open',
      })
    })
  })

  describe('colors', () => {
    it('deve ter as cores semânticas do design system', () => {
      const expectedKeys = [
        'background', 'foreground', 'card', 'cardForeground',
        'popover', 'popoverForeground', 'primary', 'primaryForeground',
        'secondary', 'muted', 'mutedForeground', 'accent',
        'destructive', 'border', 'ring', 'sidebar',
        'success', 'warning', 'info', 'purple',
        'surfaceSubtle', 'codeSubtle', 'codeBlock',
      ]
      expect(Object.keys(colors)).toEqual(expectedKeys)
    })

    it('todos os valores devem ser referências CSS var()', () => {
      for (const [key, value] of Object.entries(colors)) {
        expect(value).toMatch(/^var\(--color-.+\)$/)
      }
    })
  })
})
