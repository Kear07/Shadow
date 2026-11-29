'use client'

/**
 * Shadow Design System
 *
 * Tokens + Components — single import path.
 *
 * Usage:
 *   import { Button, IconButton, Spinner } from '@/design-system'
 *   import { fontSize, zIndex, colors } from '@/design-system'
 */

// ── Tokens ──
export {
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
} from './tokens'

// ── Components (alphabetical) ──
export { ActivityFeed, type ActivityFeedProps, type ActivityEvent, type ActivityEventKind } from './components/ActivityFeed'
export { AnimatedCount } from './components/AnimatedCount'
export { Avatar } from './components/Avatar'
export { Badge } from './components/Badge'
export { BackupTimeline, BackupProgressOverlay, type BackupEntry } from './components/BackupTimeline'
export { BusySpinner } from './components/BusySpinner'
export { Button } from './components/Button'
export { Card, CardHeader, CardBody } from './components/Card'
export { Carousel } from './components/Carousel'
export { Checkbox } from './components/Checkbox'
export { Collapsible, CollapsibleContent } from './components/Collapsible'
export { ConfirmDialog } from './components/ConfirmDialog'
export { ConnectionBadge } from './components/ConnectionBadge'
export { ContentPreview } from './components/ContentPreview'
export { CopyButton } from './components/CopyButton'
export { DataRow } from './components/DataRow'
export { Dialog } from './components/Dialog'
export { Divider } from './components/Divider'
export { DropdownBackdrop } from './components/DropdownBackdrop'
export { EmptyState } from './components/EmptyState'
export { ErrorBanner } from './components/ErrorBanner'
export { ExpandableCard } from './components/ExpandableCard'
export { FileDropZone } from './components/FileDropZone'
export { FormField } from './components/FormField'
export { FormPageLayout } from './components/FormPageLayout'
export { HoverDetail } from './components/HoverDetail'
export { KeyValueEditor, kvPair, type KeyValuePair } from './components/KeyValueEditor'
export { IconButton } from './components/IconButton'
export { InfoHint } from './components/InfoHint'
export { Input } from './components/Input'
export { Kbd } from './components/Kbd'
export { LevelStepper } from './components/LevelStepper'
export { MenuItem } from './components/MenuItem'
export { MetadataGrid } from './components/MetadataGrid'
export { NavIconButton } from './components/NavIconButton'
export { IconStrip } from './components/IconStrip'
export { OnboardingTour, resetOnboardingTour, type OnboardingStep } from './components/OnboardingTour'
export { PageHeader } from './components/PageHeader'
export { Popover, PopoverTrigger, PopoverContent } from './components/Popover'
export { Pressable } from './components/Pressable'
export { PopoverItem } from './components/PopoverItem'
export { ProgressBar } from './components/ProgressBar'
export { RegistryAvailableCard, type RegistryAvailableCardProps } from './components/RegistryAvailableCard'
export { RegistryItemCard, type RegistryItemCardProps } from './components/RegistryItemCard'
export { ResizeHandle } from './components/ResizeHandle'
export { SearchInput } from './components/SearchInput'
export { SectionHeader } from './components/SectionHeader'
export { SegmentedControl } from './components/SegmentedControl'
export { Select } from './components/Select'
export { SelectionCard } from './components/SelectionCard'
export { SessionRow } from './components/SessionRow'
export { SessionStatusBar, resolveSessionStatusVariant } from './components/SessionStatusBar'
export { SettingsModal } from './components/SettingsModal'
export { SettingsNavItem } from './components/SettingsNavItem'
export { SettingsPageLayout } from './components/SettingsPageLayout'
export { SettingsRow } from './components/SettingsRow'
export { SettingsToggle } from './components/SettingsToggle'
export { SidebarGroupHeader } from './components/SidebarGroupHeader'
export { SidebarItem } from './components/SidebarItem'
export { Skeleton } from './components/Skeleton'
export { Slider } from './components/Slider'
export { SourceToolBadge, SourceToolDot } from './components/SourceToolBadge'
export { Spinner } from './components/Spinner'
export { StatChip } from './components/StatChip'
export { StatusDot } from './components/StatusDot'
export { StatusCircle } from './components/StatusCircle'
export { StepIndicator } from './components/StepIndicator'
export { StepPipeline, StepConnector, StepNode, StepNodeIcon, StepNodeContent, MiniPipeline, getStepStatusConfig } from './components/StepPipeline'
export type { StepNodeStatus } from './components/StepPipeline'
export { Tabs } from './components/Tabs'
export { Textarea } from './components/Textarea'
export { TextDivider } from './components/TextDivider'
export { ToastContainer } from './components/ToastContainer'
export { Toggle } from './components/Toggle'
export { Tooltip } from './components/Tooltip'

// ── Hooks ──
export { useAnimatedVisibility } from './hooks/useAnimatedVisibility'
export { useClickOutside } from './hooks/useClickOutside'
export { useMenuKeyboard } from './hooks/useMenuKeyboard'
export { usePopoverPosition } from './hooks/usePopoverPosition'
export { useDropdownPosition } from './hooks/useDropdownPosition'
export { usePopoverState } from './hooks/usePopoverState'
export { SelectorChip } from './components/SelectorChip'
export { DropdownRow } from './components/DropdownRow'
export { DropdownPanel } from './components/DropdownPanel'
export { ToolPanel } from './components/ToolPanel'
export { ToolStepRow } from './components/ToolStepRow'
export { ToolResultToggle, ToolCodeBlock, ToolQuote, ToolErrorBlock, ToolArgsBlock } from './components/ToolContentParts'
export { ChatBubble } from './components/ChatBubble'
export { ChatAvatar } from './components/ChatAvatar'
export { AvatarInfoPopover, type AgentInfo } from './components/AvatarInfoPopover'
export { ChatInputShell } from './components/ChatInputShell'
export { ChatInputBar } from './components/ChatInputBar'
export { AgentCard, AgentCardAvatar } from './components/AgentCard'
export { PlanRow } from './components/PlanRow'
export { SidebarFooter } from './components/SidebarFooter'
export { SidebarSessionRow } from './components/SidebarSessionRow'
export { ToolbarHeader } from "./components/ToolbarHeader";
