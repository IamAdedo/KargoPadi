'use client';

import type { ParsedProduct } from '@kargopadi/shared';
import { useState, type FormEvent } from 'react';
import { formatNgn, formatRmb } from '../../lib/format';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api/v1';

const PLATFORM_LABELS: Record<string, string> = {
  TAOBAO: 'Taobao',
  TMALL: 'Tmall',
  ALIBABA_1688: '1688',
};

export function ProductLinkForm() {
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [product, setProduct] = useState<ParsedProduct | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!url.trim() || loading) return;

    setLoading(true);
    setError(null);
    setProduct(null);

    try {
      const response = await fetch(`${API_URL}/products/parse`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url: url.trim() }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        const message = Array.isArray(payload?.message)
          ? payload.message.join(', ')
          : payload?.message;
        throw new Error(message ?? `Request failed (${response.status})`);
      }
      setProduct(payload as ParsedProduct);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex w-full flex-col gap-6">
      <form
        onSubmit={handleSubmit}
        className="flex w-full flex-col gap-3 rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm sm:flex-row dark:border-zinc-800 dark:bg-zinc-900"
      >
        <label htmlFor="product-url" className="sr-only">
          Product link
        </label>
        <input
          id="product-url"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          placeholder="Paste a Taobao / Tmall / 1688 link or share snippet"
          className="min-w-0 flex-1 rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-sm outline-none transition focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 dark:border-zinc-700 dark:bg-zinc-950"
          autoComplete="off"
          spellCheck={false}
        />
        <button
          type="submit"
          disabled={loading || !url.trim()}
          className="rounded-xl bg-orange-600 px-6 py-3 text-sm font-semibold text-white transition hover:bg-orange-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loading ? 'Finding item...' : 'Find item'}
        </button>
      </form>

      <div aria-live="polite">
        {error && (
          <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
            {error}
          </p>
        )}
      </div>

      {product && (
        <article className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-full bg-orange-100 px-2 py-0.5 font-medium text-orange-700 dark:bg-orange-950 dark:text-orange-300">
                  {PLATFORM_LABELS[product.platform] ?? product.platform}
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 font-medium ${
                    product.cargoType === 'SPECIAL'
                      ? 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
                      : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                  }`}
                >
                  {product.cargoType === 'SPECIAL' ? 'Special cargo' : 'General cargo'}
                </span>
                {product.cached && <span className="text-zinc-400">cached</span>}
              </div>
              <h2 className="mt-3 text-xl font-semibold leading-snug">{product.titleEn}</h2>
              <p className="mt-1 truncate text-sm text-zinc-500">{product.titleZh}</p>
            </div>
            <div className="flex gap-2">
              {product.images.slice(0, 3).map((image) => (
                // eslint-disable-next-line @next/next/no-img-element -- remote marketplace images
                <img
                  key={image}
                  src={image}
                  alt=""
                  className="h-20 w-20 rounded-xl border border-zinc-200 object-cover dark:border-zinc-700"
                />
              ))}
            </div>
          </div>

          <div className="mt-6 overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
            <table className="min-w-full text-sm">
              <thead className="bg-zinc-50 text-left text-xs uppercase tracking-wide text-zinc-500 dark:bg-zinc-950">
                <tr>
                  <th className="px-4 py-3 font-medium">Variant</th>
                  <th className="px-4 py-3 font-medium">Stock</th>
                  <th className="px-4 py-3 font-medium">Seller price</th>
                  <th className="px-4 py-3 text-right font-medium">You pay (Stage 1)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {product.skus.map((sku) => (
                  <tr key={sku.skuId}>
                    <td className="px-4 py-3">{sku.name}</td>
                    <td className="px-4 py-3 text-zinc-500">{sku.stock}</td>
                    <td className="px-4 py-3 text-zinc-500">{formatRmb(sku.priceRmb)}</td>
                    <td className="px-4 py-3 text-right font-semibold">
                      {formatNgn(sku.quote.totalNgn)}
                      {sku.quote.quantity > 1 && (
                        <span className="ml-1 text-xs font-normal text-zinc-400">
                          × {sku.quote.quantity} (MOQ)
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="mt-4 text-xs leading-relaxed text-zinc-500">
            Stage 1 total covers the item, China domestic shipping and a{' '}
            {product.pricingConfig.commissionPct}% service commission (FX spread{' '}
            {product.pricingConfig.fxSpreadPct}%). International freight is quoted after the
            warehouse weighs and inspects your parcel.
          </p>
        </article>
      )}
    </div>
  );
}
