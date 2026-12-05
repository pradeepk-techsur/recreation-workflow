export function PageHeading({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <header className="vrm-page-heading">
      <div>
        {eyebrow && <p className="vrm-eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        {description && <p className="vrm-lead">{description}</p>}
      </div>
      {action && <div className="vrm-page-action">{action}</div>}
    </header>
  );
}
