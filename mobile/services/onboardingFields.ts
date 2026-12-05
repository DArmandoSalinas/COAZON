/** Pure checks for the onboarding form. */

export type SexChoice = 'M' | 'F' | 'O';

/** Name is required and sex must be chosen; nothing is pre-selected. */
export function canContinueBasics(name: string, sex: SexChoice | null): boolean {
  return name.trim().length > 0 && sex !== null;
}
