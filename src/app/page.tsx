import { DocumentLibrary } from "@/components/DocumentLibrary";

export default function Home() {
  return (
    <main className="mx-auto max-w-3xl space-y-8 p-8">
      <header>
        <h1 className="text-3xl font-bold">DocuMind</h1>
        <p className="text-gray-500">Your AI document assistant. Upload a PDF to get started.</p>
      </header>
      <DocumentLibrary />
    </main>
  );
}
