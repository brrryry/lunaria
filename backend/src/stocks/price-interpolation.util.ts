export interface PricePoint {
  date: string;
  price: number;
}

/**
 * Linearly interpolates a security's price on `dateStr` from chronologically sorted points.
 */
export function interpolatePriceOnDate(
  pts: PricePoint[] | undefined,
  dateStr: string,
): number {
  if (!pts || pts.length === 0) return 1;
  if (dateStr <= pts[0].date) return pts[0].price;
  if (dateStr >= pts[pts.length - 1].date) return pts[pts.length - 1].price;

  for (let i = 0; i < pts.length - 1; i++) {
    if (dateStr >= pts[i].date && dateStr <= pts[i + 1].date) {
      const d0 = new Date(pts[i].date).getTime();
      const d1 = new Date(pts[i + 1].date).getTime();
      const d = new Date(dateStr).getTime();
      if (d1 === d0) return pts[i].price;
      const ratio = (d - d0) / (d1 - d0);
      return pts[i].price + ratio * (pts[i + 1].price - pts[i].price);
    }
  }

  return pts[pts.length - 1].price;
}
