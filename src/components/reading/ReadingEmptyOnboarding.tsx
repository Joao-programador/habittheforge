import { useRef } from "react";
import { BookOpen, Camera, LineChart, Sparkles, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";

interface ReadingEmptyOnboardingProps {
  onStartWithPhoto: () => void;
  onImportJson: (rawJson: string) => void;
}

const STEPS = [
  {
    step: "Passo 1",
    title: "Fotografe o sumário",
    description:
      "Envie uma ou mais fotos das páginas de índice ou sumário do livro na ordem em que aparecem.",
    icon: Camera,
  },
  {
    step: "Passo 2",
    title: "Leitura inteligente com IA",
    description:
      "A IA identifica capítulos, páginas iniciais e sugere sua meta diária sem preenchimento manual.",
    icon: Sparkles,
  },
  {
    step: "Passo 3",
    title: "Acompanhe no Caderno",
    description:
      "Registre onde parou todos os dias, acompanhe a curva Real vs Ideal e guarde notas de margem.",
    icon: LineChart,
  },
];

export function ReadingEmptyOnboarding({
  onStartWithPhoto,
  onImportJson,
}: ReadingEmptyOnboardingProps) {
  const fileRef = useRef<HTMLInputElement>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      onImportJson(String(reader.result || ""));
      if (fileRef.current) fileRef.current.value = "";
    };
    reader.readAsText(file);
  };

  return (
    <section className="surface-card p-5 sm:p-8 space-y-6 animate-fade-in">
      <div className="flex flex-col items-center text-center space-y-3 max-w-xl mx-auto pt-2">
        <div className="w-12 h-12 rounded-2xl bg-primary/15 border border-primary/30 flex items-center justify-center text-primary">
          <BookOpen className="w-6 h-6" />
        </div>
        <div className="space-y-1.5">
          <p className="text-[11px] font-mono uppercase tracking-[0.18em] text-primary">
            Estante Vazia
          </p>
          <h2 className="font-display text-2xl sm:text-3xl tracking-tight text-foreground">
            Comece seu Caderno de Leitura
          </h2>
          <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
            Transforme qualquer livro em um plano diário de páginas com mapa de capítulos, notas de margem e previsão real de término.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        {STEPS.map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.step}
              className="rounded-xl border border-border/50 bg-background/60 p-4 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-mono uppercase tracking-[0.16em] px-2 py-0.5 rounded bg-primary/15 text-primary border border-primary/25 font-semibold">
                  {item.step}
                </span>
                <Icon className="w-4 h-4 text-primary shrink-0" />
              </div>
              <h3 className="font-display text-sm tracking-tight text-foreground">
                {item.title}
              </h3>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {item.description}
              </p>
            </div>
          );
        })}
      </div>

      <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-1">
        <Button
          type="button"
          onClick={onStartWithPhoto}
          className="w-full sm:w-auto min-h-[44px] px-6 bg-primary hover:bg-primary/90 text-primary-foreground font-semibold gap-2 glow-primary"
        >
          <Camera className="w-4 h-4" />
          <span>Fotografar sumário e adicionar livro</span>
        </Button>

        <Button
          type="button"
          variant="outline"
          onClick={() => fileRef.current?.click()}
          className="w-full sm:w-auto min-h-[44px] px-4 gap-2 text-xs text-muted-foreground hover:text-foreground"
        >
          <Upload className="w-3.5 h-3.5" />
          <span>Importar backup .json</span>
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          onChange={handleFileChange}
          className="hidden"
        />
      </div>
    </section>
  );
}
