"use client";

export interface InfoPopoverButtonProps {
  id: string;
  label: string;
  title: string;
  description: string;
  isOpen: boolean;
  onToggle: (id: string) => void;
}

export function InfoPopoverButton({
  id,
  label,
  title,
  description,
  isOpen,
  onToggle,
}: InfoPopoverButtonProps) {
  const popoverId = `kpi-info-popover-${id}`;

  return (
    <span className="kpi-info-wrap">
      <button
        type="button"
        className="kpi-info-btn"
        aria-label={label}
        aria-expanded={isOpen}
        aria-controls={isOpen ? popoverId : undefined}
        onClick={() => onToggle(id)}
      >
        <span aria-hidden="true">i</span>
      </button>
      {isOpen && (
        <div
          id={popoverId}
          role="region"
          aria-label={title}
          className="kpi-info-popover"
        >
          <strong>{title}</strong>
          <p>{description}</p>
        </div>
      )}
    </span>
  );
}
