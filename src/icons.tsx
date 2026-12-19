import type { ReactNode } from 'react'

function Icon({ size = 18, children }: { size?: number; children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  )
}

type Props = { size?: number }

export const SearchIcon = (p: Props) => (
  <Icon {...p}>
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.8-3.8" />
  </Icon>
)
export const ArrowLeftIcon = (p: Props) => (
  <Icon {...p}>
    <path d="M19 12H5m6-6-6 6 6 6" />
  </Icon>
)
export const ArrowRightIcon = (p: Props) => (
  <Icon {...p}>
    <path d="M5 12h14m-6-6 6 6-6 6" />
  </Icon>
)
export const PlusIcon = (p: Props) => (
  <Icon {...p}>
    <path d="M12 5v14M5 12h14" />
  </Icon>
)
export const PrinterIcon = (p: Props) => (
  <Icon {...p}>
    <path d="M6 9V3h12v6M6 18H4v-8h16v8h-2M7 14h10v7H7z" />
  </Icon>
)
export const DownloadIcon = (p: Props) => (
  <Icon {...p}>
    <path d="M12 4v11m-5-5 5 5 5-5M5 20h14" />
  </Icon>
)
export const RefreshIcon = (p: Props) => (
  <Icon {...p}>
    <path d="M20 12a8 8 0 1 1-2.4-5.7M20 4v5h-5" />
  </Icon>
)
export const ImageIcon = (p: Props) => (
  <Icon {...p}>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <circle cx="9" cy="10" r="1.5" />
    <path d="m4 18 5-5 4 4 3-3 4 4" />
  </Icon>
)

export const BagIcon = (p: Props) => (
  <Icon {...p}>
    <path d="M5 8h14l-1.1 11.2a2 2 0 0 1-2 1.8H8.100a2 2 0 0 1-2-1.8zM9 8V7a3 3 0 0 1 6 0v1" />
  </Icon>
)

export const TrashIcon = (p: Props) => (
  <Icon {...p}>
    <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" />
  </Icon>
)
export const GridIcon = (p: Props) => (
  <Icon {...p}>
    <path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" />
  </Icon>
)
export const ListIcon = (p: Props) => (
  <Icon {...p}>
    <path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" />
  </Icon>
)
export const SlidersIcon = (p: Props) => (
  <Icon {...p}>
    <path d="M4 7h9M17 7h3M4 17h3M11 17h9M15 4v6M9 14v6" />
  </Icon>
)
export const UserIcon = (p: Props) => (
  <Icon {...p}>
    <circle cx="12" cy="8" r="4" />
    <path d="M4 21a8 8 0 0 1 16 0" />
  </Icon>
)

/** A etiqueta de inventário usada como marca do site. */
export const GlassIcon = (p: Props) => (
  <Icon {...p}>
    <path d="M7 3h10v4a5 5 0 0 1-10 0V3zM7 7h10M12 12v8M8 21h8" />
  </Icon>
)
export const TagMark = ({ size = 26 }: Props) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="currentColor"
      fillRule="evenodd"
      d="M2 4a2 2 0 0 1 2-2h8.2a2 2 0 0 1 1.4.6l8 8a2 2 0 0 1 0 2.8l-8.2 8.2a2 2 0 0 1-2.8 0l-8-8A2 2 0 0 1 2 12.2zm5.5 1.4a2.1 2.1 0 1 0 0 4.2 2.1 2.1 0 0 0 0-4.2z"
    />
  </svg>
)
