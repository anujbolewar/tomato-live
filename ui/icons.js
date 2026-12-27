import {
  LayoutGrid,
  ShoppingBag,
  Motorbike,
  ChartNoAxesCombined,
  LocateFixed,
  ArrowUpRight,
  CodeXml,
  GitBranch,
  ChevronRight,
  MapPin,
  Play,
  Maximize2,
  ArrowRight,
  X,
  Pause,
  Timer,
  CircleCheck,
  Store,
  House,
  PackageCheck,
  ChefHat,
  ArrowLeft,
  RefreshCw,
  Clock3,
  Route,
  Radio,
  ShieldCheck,
  Minimize2,
  Copy,
} from "lucide";
const icons = {
  LayoutGrid,
  ShoppingBag,
  Motorbike,
  ChartNoAxesCombined,
  LocateFixed,
  ArrowUpRight,
  CodeXml,
  GitBranch,
  ChevronRight,
  MapPin,
  Play,
  Maximize2,
  ArrowRight,
  X,
  Pause,
  Timer,
  CircleCheck,
  Store,
  House,
  PackageCheck,
  ChefHat,
  ArrowLeft,
  RefreshCw,
  Clock3,
  Route,
  Radio,
  ShieldCheck,
  Minimize2,
  Copy,
};
export function icon(name) {
  return (
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    icons[name]
      .map(
        ([tag, attrs]) =>
          "<" +
          tag +
          " " +
          Object.entries(attrs)
            .map(([k, v]) => k + '="' + v + '"')
            .join(" ") +
          "/>",
      )
      .join("") +
    "</svg>"
  );
}
