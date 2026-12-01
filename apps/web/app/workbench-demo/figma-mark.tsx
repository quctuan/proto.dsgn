export function FigmaMark({ size = 16 }: { size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
      <path d="M12 2.5H8.8a3.2 3.2 0 1 0 0 6.4H12m0-6.4h3.2a3.2 3.2 0 1 1 0 6.4H12m0-6.4v6.4m0 0H8.8a3.2 3.2 0 1 0 0 6.4H12m0-6.4v6.4m0 0v3.2a3.2 3.2 0 1 1-3.2-3.2H12Z" />
      <circle cx="15.2" cy="12.1" r="3.2" />
    </svg>
  );
}
