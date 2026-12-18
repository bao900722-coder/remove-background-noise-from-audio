"use client";

import { useEffect, useRef, useState } from "react";

type PlanPriceOption = { tier: string; amount: string; label: string };

/**
 * A card that sells several plans under one roof (the monthly pair, the yearly pair): the big figure
 * always belongs to the plan the visitor's radio has picked, and says which one it is — the card never
 * shows one plan's price while another is selected or reachable from the same card. The initial figure
 * is the card's default-checked option, so the server-rendered state and the checked radio agree.
 */
export function YearlyCardPrice({ options, defaultTier }: { options: readonly PlanPriceOption[]; defaultTier?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [picked, setPicked] = useState<PlanPriceOption>(
    options.find((option) => option.tier === defaultTier) ?? options[0],
  );
  useEffect(() => {
    const card = ref.current?.closest("article");
    if (!card) return;
    const sync = () => {
      const checked = card.querySelector<HTMLInputElement>('input[type="radio"]:checked');
      const found = options.find((option) => option.tier === checked?.value);
      if (found) setPicked(found);
    };
    sync();
    // capture: a change on any radio inside the card is seen even if another handler stops it
    card.addEventListener("change", sync, true);
    return () => card.removeEventListener("change", sync, true);
  }, [options]);
  return (
    <span ref={ref}>
      {picked.amount}
      {options.length > 1 ? <span className="ss-plan-price-name">{picked.label}</span> : null}
    </span>
  );
}
