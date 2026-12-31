import { useEffect, useSyncExternalStore } from "react";
import {
  detectEffects,
  effectsLevel,
  subscribeEffects,
  type EffectsLevel,
} from "./effects-store";

const onServer = () => "full" as const;

/** The level, for a component that draws something else with less effects. */
export function useEffectsLevel(): EffectsLevel {
  const level = useSyncExternalStore(subscribeEffects, effectsLevel, onServer);
  useEffect(detectEffects, []);
  return level;
}
