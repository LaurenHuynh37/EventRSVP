import type { Status } from '../api/types'
import { statusInfo } from '../domain/status'
import { Icon } from './Icon'

// A status in words plus an icon. Colour is added by CSS from data-status,
// but it is never the only thing telling statuses apart.
export function StatusBadge({ status }: { status: Status }) {
  const info = statusInfo(status)
  return (
    <span className="status-badge" data-status={status}>
      <Icon name={info.icon} />
      <span>{info.label}</span>
    </span>
  )
}
