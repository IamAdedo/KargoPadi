import { ProductLinkForm } from './components/product-link-form';

export default function Home() {
  return (
    <div className="flex flex-1 flex-col bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      <header className="border-b border-zinc-200 bg-white/80 backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/80">
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between px-6 py-4">
          <span className="text-lg font-bold tracking-tight">
            Kargo<span className="text-orange-600">Padi</span>
          </span>
          <nav className="flex gap-5 text-sm text-zinc-500 dark:text-zinc-400">
            <span>Shop</span>
            <span>Locker</span>
            <span>Support</span>
          </nav>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-10 px-6 py-14">
        <section className="flex flex-col items-center gap-4 text-center">
          <h1 className="max-w-2xl text-4xl font-bold tracking-tight sm:text-5xl">
            Shop China. Delivered to Nigeria.
          </h1>
          <p className="max-w-xl text-lg leading-relaxed text-zinc-600 dark:text-zinc-400">
            Paste a Taobao, Tmall or 1688 link. We translate it, price it in Naira and handle
            the rest: procurement, QC photos, consolidation and international shipping.
          </p>
        </section>

        <ProductLinkForm />
      </main>

      <footer className="border-t border-zinc-200 py-6 text-center text-xs text-zinc-400 dark:border-zinc-800">
        KargoPadi · Cross-border shopping agent · Lagos, Nigeria
      </footer>
    </div>
  );
}
