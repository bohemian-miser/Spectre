/** The link from a drawn circuit to its address machine in hexmachine (`addressMachine.ts`). The link is deflated, which takes a moment; there is no link until it is. */
import { useEffect, useState } from 'react';
import { addressHref } from './addressMachine';
import { MACHINE_LABEL } from './machine';
import type { Drawn } from './repeatsJob';

export function AddressLink(props: { drawn: Drawn; testId: string; before?: string }): JSX.Element | null {
  const { choice, root, first, word } = props.drawn;
  const [href, setHref] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setHref(null);
    addressHref(choice.subset, choice.combo, { root, ...first }, word.length).then((h) => { if (live) setHref(h); }, () => undefined);
    return () => { live = false; };
  }, [choice, root, first, word]);
  if (!href) return null;
  return <>{props.before}<a href={href} target="_blank" rel="noreferrer" data-testid={props.testId}>{MACHINE_LABEL.address}</a></>;
}
