import PookalamGenerator from "@/components/pookalam-generator"

export default function Page() {
  return (
    <main className="mx-auto max-w-5xl p-6 md:p-10">
      <header className="mb-6 md:mb-8">
        <h1 className="text-pretty text-3xl font-semibold tracking-tight md:text-4xl">Image to Pookalam</h1>
        <p className="mt-2 text-muted-foreground max-w-2xl">
          Upload an image and generate a circular pookalam layout using real flower color options. Download the plan and
          recreate it with petals.
        </p>
      </header>

      <PookalamGenerator />
    </main>
  )
}
