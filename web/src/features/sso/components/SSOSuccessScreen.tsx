interface SSOSuccessScreenProps {
  user?: { name: string; email: string; sub?: string; hd?: string; } | null;
  onComplete?: () => void;
}
export function SSOSuccessScreen(_props: SSOSuccessScreenProps) { return null; }
export default SSOSuccessScreen;
