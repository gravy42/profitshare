// Small names the deck editor's files share: where a part of the editor is, how to go there, and how a slide is named.
import type { SlideSpec } from '../engine/types';
import { layoutName, slideLabel } from '../engine/deckEdit';
import { type Lead } from '../deck-runtime/runtime';
import { type PanelKey } from './jump';

/** Somewhere else in the app a note can send you: a panel on this tab, or another tab. */
export type Place = { panel: PanelKey } | { tab: string };
export type Go = (to: Place) => void;
export interface Fit {
  id: string;
  words: number;
  fits: number | null;
}
/** A slide's own label, unless it only repeats the layout's name ("The plan" on a Plan slide). */
const plain = (t: string) =>
  t
    .trim()
    .toLowerCase()
    .replace(/^the\s+/, '');
export const labelOf = (s: SlideSpec): string => {
  const l = slideLabel(s);
  return plain(l) === plain(layoutName(s.layout)) ? '' : l;
};
export const overflowText = (f: Fit | undefined): string =>
  `There is too much on this slide: it runs past the edge even at the smallest type size. ${f && f.fits ? `It has about ${f.words} words, and about ${f.fits} fit. Cut some` : 'Cut some text'}, or split it over two slides.`;
export type Person = { id: string; slug: string; name: string; lead: Lead };
