// Preserve the distinction between rare outcomes and sample endpoints when rounding percentages.
export function formatProbability(prob: number, digits = 0): string {
  const percent = prob * 100;
  const unit = 10 ** -digits;
  if (prob > 0 && percent < unit) return `<${unit}%`;
  if (prob < 1 && percent > 100 - unit) return `>${(100 - unit).toFixed(digits)}%`;
  return `${percent.toFixed(digits)}%`;
}
