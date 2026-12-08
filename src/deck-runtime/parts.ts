// The shapes the mount's parts pass around: what goes into an element, one drawn slide, one counting number.
export type Kid = Node | string | null | undefined | false;
export interface Part {
  index: number;
  layout: string;
  section: HTMLElement;
  box: HTMLElement;
  cells: HTMLElement[];
  counts: HTMLElement[];
  veils?: HTMLElement;
  inks?: { plain: Record<string, string>; turned: Record<string, string>; turnedBg: string };
  update?: () => void;
}
export interface Count {
  e: HTMLElement;
  live: HTMLElement;
  pre: string;
  post: string;
  to: number;
  dec: number;
  group: boolean;
}
export type Timer = ReturnType<typeof setTimeout>;
