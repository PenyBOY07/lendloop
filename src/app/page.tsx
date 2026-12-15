import { AuthCta, PublicToolList } from "@/components/PublicToolList";

export default function Home() {
  return (
    <div className="space-y-10">
      <section className="py-8 text-center">
        <h1 className="text-4xl font-semibold tracking-tight">LendLoop</h1>
        <p className="mt-3 text-lg text-stone-600">Borrow what you need. Lend what you don&apos;t.</p>
        <div className="mt-6">
          <AuthCta />
        </div>
      </section>
      <section>
        <h2 className="mb-4 text-lg font-semibold">Available in your neighbourhood</h2>
        <PublicToolList />
      </section>
    </div>
  );
}
