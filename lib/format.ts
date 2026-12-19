const cadFormatter = new Intl.NumberFormat("en-CA", {
  style: "currency",
  currency: "CAD",
});

// Decimal strings from the API ("85000.5") or numbers -> "$85,000.50". Null -> "—".
export function formatCad(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  const amount = Number(value);
  if (Number.isNaN(amount)) return "—";
  return cadFormatter.format(amount);
}

const cadWholeFormatter = new Intl.NumberFormat("en-CA", {
  style: "currency",
  currency: "CAD",
  maximumFractionDigits: 0,
});

// 2700000 -> "$2,700,000": for overviews, where cents are noise.
export function formatCadWhole(amount: number): string {
  return cadWholeFormatter.format(amount);
}
