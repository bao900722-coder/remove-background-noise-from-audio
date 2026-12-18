"use client";

import { useEffect, useRef, useState } from "react";

type YearlyOption = { tier: string; amount: string };

/**
 * The yearly card's big monthly-equivalent figure: it follows the yearly plan the visitor's radio has picked,
 * so the card never shows one plan's price while another is selected.
 */
export function YearlyCardPrice({ options }: { options: readonly YearlyOption[] }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [amount, setAmount] = useState(options[options.length - 1]?.amount ?? "");
  useEffect(() => {
    const card = ref.current?.closest("article");
    if (!card) return;
    const sync = () => {
      const checked = card.querySelector<HTMLInputElement>('input[type="radio"]:checked');
      const picked = options.find((option) => option.tier === checked?.value) ?? options[options.length - 1];
      if (picked) setAmount(picked.amount);
    };
    sync();
    // React manages these radios; "input" fires before "change" and covers programmatic picks too.
    card.addEventListener("input", sync);
    card.addEventListener("change", sync);
    return () => {
      card.removeEventListener("input", sync);
      card.removeEventListener("change", sync);
    };
  }, [options]);
  return <span ref={ref}>{amount}</span>;
}
