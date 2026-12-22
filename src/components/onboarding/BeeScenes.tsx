import type { CSSProperties, ReactNode } from "react";
import "./bee-scenes.css";

/**
 * The onboarding bee: the front-facing bee from the Figma file
 * (assets/assistant/figma-bee-front.svg), split into parts that can move, in
 * three situations. Every scene is decorative; the text beside it says it all.
 */
export type SceneState = "pending" | "active" | "seen";

const NAVY = "#475796";
const INK = "#4B5457";
const ORANGE = "#E86E40";
const LINE = "#E6E6E8";
const LILAC = "#8B85C9";

/** Entrance order inside a scene, in milliseconds. */
const at = (delay: number) => ({ "--delay": `${delay}ms` }) as CSSProperties;

/** `x`/`y` is the middle of the body. `eyes` replaces the open eyes; `lens` is drawn over the face. */
const Bee = ({ x, y, tilt = 0, eyes, lens }: { x: number; y: number; tilt?: number; eyes?: ReactNode; lens?: ReactNode }) => (
  <g transform={`translate(${x} ${y}) rotate(${tilt}) scale(.2) translate(-645.5 -430)`} fill="none" strokeLinecap="round">
    <path d="M556 81Q566 118 600 145M735 81Q725 118 691 145" stroke={NAVY} strokeWidth="21" />
    <g className="bee-wing bee-wing-start">
      <path d="M484 272C462 248 432 235 399 235C348 235 308 272 308 320C308 402 392 446 484 453L520 360Z" fill="#66C1EE" />
    </g>
    <g className="bee-wing bee-wing-end">
      <path d="M807 272C829 248 859 235 892 235C943 235 983 272 983 320C983 402 899 446 807 453L771 360Z" fill="#82D3F1" />
    </g>
    <path d="M571 655L625 749Q645 775 666 749L720 655Z" fill="#526297" />
    <path d="M484 495C489 556 519 614 571 655Q645 705 720 655C772 614 802 556 807 495Z" fill="#F6D988" />
    <path d="M640 570C658 604 691 632 730 647C775 607 802 552 807 495Z" fill="#FCF096" />
    <path d="M501 369C488 400 483 430 483 460Q483 480 485 497C567 603 724 603 806 497Q808 480 808 460C808 430 803 400 790 369Z" fill="#526297" />
    <path d="M608 440C607 490 617 537 638 577C704 579 764 552 806 497Q808 480 808 460C808 430 803 400 790 369Z" fill="#62709F" />
    <circle cx="645.5" cy="293.5" r="162.5" fill="#F6D988" />
    <path d="M607 136C562 262 636 385 769 400A162.5 162.5 0 0 0 607 136Z" fill="#FCF096" />
    <ellipse cx="544.5" cy="300.5" rx="37.5" ry="30" fill="#F2A4A4" />
    <ellipse cx="746.5" cy="300.5" rx="37.5" ry="30" fill="#F2A4A4" />
    {eyes ?? <path className="bee-blink" d="M566 257V272M725 257V272" stroke={INK} strokeWidth="20" />}
    <path d="M625 272Q645.5 290 666 272" stroke={INK} strokeWidth="21" />
    {lens}
  </g>
);

const Scene = ({ state, children }: { state: SceneState; children: ReactNode }) => (
  <svg viewBox="0 0 320 208" data-state={state} aria-hidden="true" className="bee-scene block w-full">{children}</svg>
);

/** Writing a task: the card fills in line by line, then gets its price and its tick. */
export const WritingBee = ({ state }: { state: SceneState }) => (
  <Scene state={state}>
    <g className="bee-float"><Bee x={226} y={112} tilt={-5} eyes={<path className="bee-blink" d="M552 266V281M711 266V281" stroke={INK} strokeWidth="20" />} /></g>
    <rect x="35" y="38" width="126" height="136" rx="10" fill="#fff" stroke={LINE} strokeWidth="1.2" />
    <circle cx="140" cy="60" r="10" fill="#F8E8C9" />
    <path d="M135.5 60.5 140 56.5 144.5 60.5V64.5H135.5Z" fill="none" stroke="#151515" strokeWidth="1.2" strokeLinejoin="round" />
    <rect className="bee-draw" style={at(200)} x="62" y="56" width="62" height="8" rx="4" fill="#39374A" />
    <rect className="bee-draw" style={at(550)} x="50" y="84" width="100" height="6" rx="3" fill={LINE} />
    <rect className="bee-draw" style={at(850)} x="50" y="98" width="100" height="6" rx="3" fill={LINE} />
    <rect className="bee-draw" style={at(1150)} x="86" y="112" width="64" height="6" rx="3" fill={LINE} />
    <g className="bee-pop" style={at(1550)}>
      <rect x="48" y="138" width="52" height="24" rx="12" fill={ORANGE} />
      <text x="74" y="154.5" textAnchor="middle" fontSize="12" fontWeight="600" fill="#fff">₪80</text>
    </g>
    <g className="bee-pop" style={at(1850)}>
      <circle cx="37" cy="40" r="13" fill="#4C996E" stroke="#fff" strokeWidth="3" />
      <path d="M31.5 40.5 35.5 44.5 43 36.5" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    </g>
    <g className="bee-write">
      <path d="M196 124Q182 138 167 128" fill="none" stroke={NAVY} strokeWidth="4.6" strokeLinecap="round" />
      <g transform="translate(167 128) rotate(38)">
        <rect x="-19" y="-4" width="30" height="8" rx="1.5" fill={ORANGE} />
        <rect x="11" y="-4" width="6" height="8" rx="2" fill="#F2A4A4" />
        <path d="M-19-4-28 0-19 4Z" fill="#F8E8C9" /><path d="M-25-1.3-28 0-25 1.3Z" fill={INK} />
      </g>
    </g>
  </Scene>
);

const Pin = ({ x, y, delay, price }: { x: number; y: number; delay: number; price: string }) => (
  <g className="bee-drop" style={at(delay)}>
    <path d={`M${x} ${y}C${x - 7} ${y - 9} ${x - 13} ${y - 15} ${x - 13} ${y - 23}A13 13 0 0 1 ${x + 13} ${y - 23}C${x + 13} ${y - 15} ${x + 7} ${y - 9} ${x} ${y}Z`} fill={ORANGE} />
    <circle cx={x} cy={y - 23} r="5" fill="#fff" />
    <rect x={x - 19} y={y + 5} width="38" height="17" rx="8.5" fill="#fff" stroke={LINE} />
    <text x={x} y={y + 17.2} textAnchor="middle" fontSize="10" fontWeight="600" fill="#151515">{price}</text>
  </g>
);

/** Looking for work nearby: a map, tasks landing on it, and a bee with a magnifying glass. */
export const SearchingBee = ({ state }: { state: SceneState }) => (
  <Scene state={state}>
    <g fill="none" stroke="#fff" strokeWidth="11">
      <path d="M-10 66C70 44 90 120 160 116S250 40 330 62" /><path d="M84 -10C70 60 104 120 74 220" /><path d="M232-10C250 70 214 130 246 220" /><path d="M-10 170H330" strokeWidth="8" />
    </g>
    <rect x="268" y="92" width="44" height="56" rx="8" fill="#DDF0E3" /><rect x="102" y="8" width="58" height="26" rx="8" fill="#DDEAF8" /><rect x="8" y="98" width="46" height="50" rx="8" fill="#DDEAF8" />
    <Pin x={46} y={60} delay={250} price="₪60" />
    <Pin x={276} y={66} delay={420} price="₪120" />
    <Pin x={262} y={168} delay={590} price="₪80" />
    <path d="M18 188C52 206 100 204 138 178" fill="none" stroke={NAVY} strokeWidth="2.4" strokeLinecap="round" strokeDasharray="1 7" opacity=".55" />
    <g className="bee-search">
      <Bee x={158} y={106} tilt={7} eyes={<path className="bee-blink" d="M566 257V272" stroke={INK} strokeWidth="20" />}
        lens={<g>
          <path d="M800 455Q868 470 862 402" stroke={NAVY} strokeWidth="22" />
          <path d="M790 334 868 424" stroke="#C9572D" strokeWidth="30" />
          <circle cx="733" cy="266" r="80" fill="#F6F9FD" stroke={ORANGE} strokeWidth="20" />
          <g className="bee-blink"><circle cx="733" cy="266" r="34" fill={INK} /><circle cx="745" cy="253" r="11" fill="#fff" /></g>
          <path d="M685 240Q695 216 718 208" stroke="#fff" strokeWidth="12" />
        </g>} />
    </g>
  </Scene>
);

const STAR = "M0-11 3.2-3.8 11-3 5.1 2.2 6.9 9.9 0 5.8-6.9 9.9-5.1 2.2-11-3-3.2-3.8Z";
const STARS = [[88, 50, -20], [120, 28, -10], [160, 20, 0], [200, 28, 10], [232, 50, 20]];

const Review = ({ x, delay, fill }: { x: number; delay: number; fill: string }) => (
  <g className="bee-pop" style={at(delay)}>
    <rect x={x} y="104" width="66" height="50" rx="8" fill="#fff" stroke={LINE} strokeWidth="1.2" />
    <circle cx={x + 50} cy="120" r="8" fill={fill} />
    <rect x={x + 10} y="113" width="26" height="5" rx="2.5" fill="#39374A" /><rect x={x + 18} y="122" width="18" height="4" rx="2" fill={LINE} />
    <rect x={x + 10} y="137" width="46" height="5" rx="2.5" fill={LINE} />
  </g>
);

/** Knowing who you work with: stars, reviews, and a bee holding the shield of the parents card. */
export const TrustedBee = ({ state }: { state: SceneState }) => (
  <Scene state={state}>
    <Review x={14} delay={700} fill="#DDEAF8" />
    <Review x={240} delay={800} fill="#F8E8C9" />
    {STARS.map(([x, y, turn], index) => (
      <g key={x} transform={`translate(${x} ${y}) rotate(${turn})`}>
        <path className="bee-pop" style={at(200 + index * 70)} d={STAR} fill={ORANGE} stroke={ORANGE} strokeWidth="2" strokeLinejoin="round" />
      </g>
    ))}
    <g className="bee-float">
      <Bee x={160} y={124} eyes={<path d="M545 275Q566 245 587 275M704 275Q725 245 746 275" stroke={INK} strokeWidth="19" />} />
      <path d="M160 126 185 135V153C185 171 174 181 160 187 146 181 135 171 135 153V135Z" fill={LILAC} stroke="#fff" strokeWidth="3" strokeLinejoin="round" />
      <path d="M160 127.5 184 136V153C184 170 173.5 180 160 185.5Z" fill="#A5A0D8" />
      <path className="bee-tick" d="M149 156 157 164 172 147" pathLength="1" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M129 134Q120 150 136 156M191 134Q200 150 184 156" fill="none" stroke={NAVY} strokeWidth="4.6" strokeLinecap="round" />
    </g>
  </Scene>
);
