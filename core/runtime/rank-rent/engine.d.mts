export function slug(value: string): string;
export function draftInventory(inputs: {
  country: string; category: string; location?: string; title: string; description: string;
}[]): {
  country: string; category: string; location: string | null; title: string; description: string; route: string;
}[];
