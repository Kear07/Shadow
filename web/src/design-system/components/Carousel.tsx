"use client"

import { useState, useCallback, useEffect, useRef, type ReactNode } from "react"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { cn } from "@/lib/utils"
import { Badge } from "./Badge"
import { SectionHeader } from "./SectionHeader"

interface CarouselProps {
  /** Section title */
  title: string
  /** Icon before the title */
  icon: ReactNode
  /** Badge count next to the title */
  count: number
  /** Carousel cards */
  children: ReactNode
  className?: string
}

/**
 * Carousel — horizontal scroll strip with title, count badge, and navigation arrows.
 *
 * Uses native scroll (no JS animation libs). Arrows auto-disable at boundaries.
 * `scrollbar-none` hides the native scrollbar.
 *
 * @example
 * <Carousel title="Novidades" icon={<Sparkles />} count={5}>
 *   <CarouselCard ... />
 *   <CarouselCard ... />
 * </Carousel>
 */
export function Carousel({ title, icon, count, children, className }: Readonly<CarouselProps>) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const [canScrollLeft, setCanScrollLeft] = useState(false)
  const [canScrollRight, setCanScrollRight] = useState(false)

  const checkScroll = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    setCanScrollLeft(el.scrollLeft > 2)
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 2)
  }, [])

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    checkScroll()
    el.addEventListener("scroll", checkScroll, { passive: true })
    let ro: ResizeObserver | null = null
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(checkScroll)
      ro.observe(el)
    }
    return () => { el.removeEventListener("scroll", checkScroll); ro?.disconnect() }
  }, [checkScroll])

  const scroll = useCallback((dir: "left" | "right") => {
    const el = scrollRef.current
    if (!el) return
    const amount = el.clientWidth * 0.7
    el.scrollBy({ left: dir === "left" ? -amount : amount, behavior: "smooth" })
  }, [])

  return (
    <div className={className}>
      {/* Header */}
      <div className="flex items-center justify-between mb-2">
        <SectionHeader size="sm" trailing={
          <Badge variant="muted" className="text-[10px] px-1.5 py-0 border-0">
            {count}
          </Badge>
        }>
          <span className="flex items-center gap-1.5">
            {icon}
            {title}
          </span>
        </SectionHeader>

        {/* Scroll arrows */}
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => scroll("left")}
            disabled={!canScrollLeft}
            className={cn(
              "p-1 rounded-md transition-colors duration-fast",
              canScrollLeft
                ? "text-muted-foreground hover:text-foreground hover:bg-muted/50"
                : "text-muted-foreground/20 cursor-default",
            )}
            aria-label="Anterior"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => scroll("right")}
            disabled={!canScrollRight}
            className={cn(
              "p-1 rounded-md transition-colors duration-fast",
              canScrollRight
                ? "text-muted-foreground hover:text-foreground hover:bg-muted/50"
                : "text-muted-foreground/20 cursor-default",
            )}
            aria-label="Próximo"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Scroll strip */}
      <div
        ref={scrollRef}
        className="flex gap-3 overflow-x-auto overscroll-x-contain scrollbar-none pb-1"
      >
        {children}
      </div>
    </div>
  )
}
