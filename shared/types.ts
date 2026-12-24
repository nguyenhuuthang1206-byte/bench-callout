export type Unit = "V" | "A" | "Ω";

export interface TestPoint {
  id: string;
  name: string;
  unit: Unit;
  lo: number;
  hi: number;
  /** ids of the points this one is fed from */
  from?: string[];
  /** parts that sit between the upstream point and this one */
  between?: string;
  /** pad position on the board drawing, 0-100 */
  x?: number;
  y?: number;
}

export type Verdict = "pass" | "low" | "high";

export interface Reading {
  point: string;
  value: number;
  verdict: Verdict;
}
