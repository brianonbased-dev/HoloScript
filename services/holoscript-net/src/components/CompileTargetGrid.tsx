'use client';

import { COMPILE_TARGET_GROUPS } from '../compileTargets';

/** CompileTargetGrid -- the "One more thing" screen: what code like the visitor's can become. */
export function CompileTargetGrid() {
  return (
    <div className="flex flex-col gap-5">
      <div className="text-center">
        <p className="text-2xl font-light tracking-tight text-white">One more thing.</p>
        <p className="mt-1 text-sm text-gray-400">
          HoloScript&apos;s compilers can turn code like this into files for each of these.
        </p>
      </div>

      {COMPILE_TARGET_GROUPS.map((group) => (
        <div key={group.label}>
          <p className="mb-2 text-xs font-semibold text-gray-400">{group.label}</p>
          <ul className="flex flex-wrap gap-2">
            {group.targets.map((target) => (
              <li
                key={target.id}
                className="rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-sm font-medium text-gray-200 whitespace-nowrap"
              >
                {target.name}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
