export const styles = `
.wsed-dialog.wsed-dialog {
  width: min(452px, 100%);
  max-height: 100%;
}

.wsed-content.wsed-content {
  overflow-y: auto;
  overscroll-behavior: contain;
  overflow-wrap: anywhere;
}

.wsed-section {
  min-width: 0;
  margin: 0;
  border: 0;
  padding: 0;
}

.wsed-section + .wsed-section {
  margin-top: 16px;
}

.wsed-section legend {
  margin-bottom: 8px;
  padding: 0;
  font-size: 13px;
  line-height: 20px;
  font-weight: 500;
  color: var(--dsw-alias-label-primary);
}

.wsed-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding: 3px;
}

.wsed-choice.wsed-choice {
  width: 32px;
  height: 32px;
  padding: 0;
}

.wsed-choice[aria-pressed='true'] {
  box-shadow: inset 0 0 0 1px var(--dsw-alias-state-business-primary);
  background: var(--dsw-alias-interactive-bg-hover);
}

.wsed-choice:focus-visible {
  outline: 2px solid var(--dsw-alias-state-business-primary);
  outline-offset: 1px;
}

.wsed-swatch {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  corner-shape: round;
  box-shadow: inset 0 0 0 0.5px var(--dsw-alias-border-l3);
  background: linear-gradient(135deg, var(--dsw-alias-label-tertiary) 0 50%, var(--dsw-alias-state-business-primary) 50% 100%);
}

.wsed-error {
  margin: 8px 0 0;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-state-error-primary);
}
`
