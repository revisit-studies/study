export function getButtonRowSizes(optionWidths: number[], availableWidth: number, gap: number, minimumButtonWidth = 0) {
  const buttonWidth = Math.max(minimumButtonWidth, optionWidths.reduce((maximum, width) => Math.max(maximum, width), 0));
  const maxColumns = Math.max(1, Math.floor((availableWidth + gap) / (buttonWidth + gap)));
  // Use the fewest rows that fit, then the fewest columns for that row count, so rows stay even (10 -> 5/5, not 6/4).
  const columns = Math.ceil(optionWidths.length / Math.ceil(optionWidths.length / maxColumns));
  const rowSizes = [];
  for (let remaining = optionWidths.length; remaining > 0; remaining -= columns) {
    rowSizes.push(Math.min(columns, remaining));
  }
  return rowSizes;
}
