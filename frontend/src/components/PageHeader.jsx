export function PageHeader({ eyebrow, title, description, action }) {
  return (
    <div className="page-heading">
      <div>
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        {description && <p className="page-description">{description}</p>}
      </div>
      {action && <div className="page-heading-action">{action}</div>}
    </div>
  )
}

export function LoadingState({ label = 'Loading your journey…' }) {
  return <div className="loading-state" role="status"><span className="spinner" />{label}</div>
}

export function ErrorState({ message, onRetry }) {
  return <div className="inline-error" role="alert"><strong>We couldn’t load this information.</strong><span>{message}</span>{onRetry && <button className="text-button" onClick={onRetry}>Try again</button>}</div>
}

export function EmptyState({ icon: Icon, title, children }) {
  return <div className="empty-state">{Icon && <span className="empty-icon"><Icon size={21} /></span>}<h3>{title}</h3>{children && <div className="empty-description">{children}</div>}</div>
}
