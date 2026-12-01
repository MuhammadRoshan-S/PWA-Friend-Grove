import React, { useRef } from 'react';
import { Plus } from 'lucide-react';
import type { ClusterGroup, Friend } from '../types';
import { daysUntilAnnualDate } from '../lib/dates';
import {
  CENTER_MEDALLION_STUDIO_PNG,
  CLUSTER_CORNER_SLOTS,
} from '../data/groveGeometry';
import type { CoinOriginMetrics } from './CoinFlipStage3D';

export interface CornerMedallions3DLayerProps {
  visible: boolean;
  hiddenClusterId: string | null;
  clusters: ClusterGroup[];
  friends: Friend[];
  stageBoxRef: React.RefObject<HTMLDivElement | null>;
  onSelectCluster: (clusterId: string, origin: CoinOriginMetrics, currentRotY: number) => void;
  onQuickRename: (cluster: ClusterGroup) => void;
}

/**
 * Renders 4 constant (stationary) 3D studio-lit corner Tree-of-Life Medallions
 * matching the Center Medallion 1:1, framed cleanly in the 4 outer corners of Home
 * with zero overlap against any inner friend pill.
 */
export const CornerMedallions3DLayer: React.FC<CornerMedallions3DLayerProps> = ({
  visible,
  hiddenClusterId,
  clusters,
  friends,
  stageBoxRef,
  onSelectCluster,
  onQuickRename,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleTapMedallion = (cornerIdx: number, cluster: ClusterGroup) => {
    const stageEl = stageBoxRef.current;
    const btnEl = btnRefs.current[cornerIdx];
    const slot = CLUSTER_CORNER_SLOTS[cornerIdx];
    if (!stageEl || !slot) return;

    const stageRect = stageEl.getBoundingClientRect();
    let origin: CoinOriginMetrics;
    if (btnEl) {
      const r = btnEl.getBoundingClientRect();
      origin = {
        cx: r.left - stageRect.left + r.width / 2,
        cy: r.top - stageRect.top + r.height / 2,
        diam: r.width,
      };
    } else {
      const ov = hostRef.current?.getBoundingClientRect() ?? stageRect;
      origin = {
        cx: ov.left - stageRect.left + (slot.xPct / 100) * ov.width,
        cy: ov.top - stageRect.top + (slot.yPct / 100) * ov.height,
        diam: (slot.diamPct / 100) * ov.width,
      };
    }

    onSelectCluster(cluster.id, origin, 0);
  };

  return (
    <div ref={hostRef} className="absolute inset-0 pointer-events-none z-10">
      {CLUSTER_CORNER_SLOTS.map((cSlot, cIdx) => {
        const cluster = clusters.find((c) => c.cornerIndex === cIdx);
        if (!cluster) return null;
        const members = friends.filter((f) => f.clusterId === cluster.id);
        const memberCount = members.length;
        const hasBday = members.some((f) => daysUntilAnnualDate(f.birthday) <= 15);
        const isHidden = hiddenClusterId === cluster.id;
        const isNamed = Boolean(cluster.name.trim());
        const showHit = visible && !isHidden;

        return (
          <div
            key={cluster.id}
            className={`absolute aspect-square ${showHit ? 'pointer-events-auto' : 'pointer-events-none'}`}
            style={{
              left: `${cSlot.xPct}%`,
              top: `${cSlot.yPct}%`,
              width: `${cSlot.diamPct}%`,
              opacity: showHit ? 1 : 0,
              transform: showHit
                ? 'translate(-50%, -50%) translate3d(0,0,0) scale(1)'
                : `translate(-50%, -50%) translate3d(${cSlot.enterOffsetX}px, ${cSlot.enterOffsetY}px, 0) scale(0.84)`,
              transition: isHidden
                ? 'opacity 90ms ease'
                : `transform 760ms cubic-bezier(0.22, 1, 0.36, 1) ${cIdx * 55}ms, opacity 480ms ease ${cIdx * 55}ms`,
            }}
          >
            {/* Constant 3D Photorealistic Center-Medallion Button (100% identical to Center Medallion!) */}
            <button
              ref={(el) => {
                btnRefs.current[cIdx] = el;
              }}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleTapMedallion(cIdx, cluster);
              }}
              aria-label={
                isNamed
                  ? `Open ${cluster.name} circle (${memberCount}/16 friends)`
                  : `Open and name circle ${cIdx + 1}`
              }
              className="w-full h-full rounded-full cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D6B15E] relative transition-transform duration-200 hover:scale-[1.06] active:scale-[0.97]"
            >
              <img
                src={CENTER_MEDALLION_STUDIO_PNG}
                alt=""
                aria-hidden="true"
                draggable={false}
                className="w-full h-full object-contain rounded-full select-none pointer-events-none transition-[filter] duration-200 group-hover:brightness-110"
                style={{
                  boxShadow: '5px 10px 14px rgba(0, 0, 0, 0.8)',
                }}
              />

              {/* Subtle golden studio hover rim */}
              <span className="pointer-events-none absolute inset-0 rounded-full ring-1 ring-[#D6B15E]/0 group-hover:ring-[#FFE294]/70 group-hover:shadow-[0_0_20px_rgba(214,177,94,0.35)] transition-all duration-200" />

              {hasBday && (
                <span className="absolute top-[5%] right-[5%] w-2.5 h-2.5 rounded-full bg-[#F5B041] ring-2 ring-[#141818] shadow-[0_0_10px_#F5B041]" />
              )}
            </button>

            {/* Clean User-Editable Name Pill (unnamed by default -> "+ Name") */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (!isNamed) {
                  onQuickRename(cluster);
                } else {
                  handleTapMedallion(cIdx, cluster);
                }
              }}
              className={`absolute top-[calc(100%+4px)] left-1/2 -translate-x-1/2 px-2 py-0.5 leading-tight rounded-full text-[9px] font-medium whitespace-nowrap shadow-[0_4px_12px_rgba(0,0,0,0.85)] flex items-center gap-1 cursor-pointer transition-colors ${
                isNamed
                  ? 'bg-[#131717]/94 border border-[#D6B15E]/45 hover:border-[#FFE08A] text-[#F4F1EA]'
                  : 'bg-[#131717]/90 border border-dashed border-[#D6B15E]/45 hover:border-[#FFE08A] text-[#E6C574]/90'
              }`}
            >
              {isNamed ? (
                <>
                  <span className="max-w-[60px] truncate">{cluster.name}</span>
                  {memberCount > 0 && (
                    <span className="text-[8px] font-mono text-[#E6C574]">{memberCount}</span>
                  )}
                </>
              ) : (
                <>
                  <Plus className="w-2.5 h-2.5 text-[#D6B15E] shrink-0" />
                  <span>Name</span>
                </>
              )}
            </button>
          </div>
        );
      })}
    </div>
  );
};

export default CornerMedallions3DLayer;
