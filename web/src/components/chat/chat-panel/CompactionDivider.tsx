import { Scissors } from "lucide-react";
import { TextDivider } from "@/design-system";

/**
 * Separador visual que indica o ponto de compactação no chat.
 * Mensagens acima dele não estão mais no contexto do modelo.
 */
export function CompactionDivider() {
  return (
    <TextDivider className="py-3 px-4">
      <span className="flex items-center gap-1.5 font-medium">
        <Scissors className="h-3 w-3" />
        Acima foi compactado
      </span>
    </TextDivider>
  );
}
