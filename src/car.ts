/**
 * Original side-view open-wheel race car, drawn for this project.
 * No team logos, sponsor marks or brand names.
 *
 * Local coordinates: the car faces +x (right), wheels point to +y, the origin
 * is roughly the centre of the body. About 150 units long, 42 tall.
 */

const NAVY_DARK = "#070C24";
const RED = "#E10600";
const YELLOW = "#FFC906";
const BLUE = "#3D8BFF";
const WHITE = "#FFFFFF";

/**
 * SVG markup for the car. `id` prefixes gradient ids so several dashboards can
 * live on one page. The race number text carries data-car-number.
 */
export function carMarkup(raceNumber: string, id: (s: string) => string): string {
  return `
  <g class="car">
    <defs>
      <linearGradient id="${id("car-body")}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#3550B8"/>
        <stop offset=".55" stop-color="#1B2A70"/>
        <stop offset="1" stop-color="#0C1442"/>
      </linearGradient>
    </defs>

    <!-- rear wing with LED light bar -->
    <rect x="-71" y="-21" width="9" height="22" fill="url(#${id("car-body")})" stroke="${WHITE}" stroke-width="1.2"/>
    <rect x="-73.5" y="-19" width="2.6" height="17" rx="1.2" fill="${BLUE}"/>
    <path d="M-74 -26 L-52 -26 L-54 -19 L-74 -19 Z" fill="${RED}"/>
    <rect x="-73" y="-17.5" width="17" height="2.4" fill="${YELLOW}"/>

    <!-- floor with blue underglow -->
    <rect x="-58" y="11" width="108" height="2.2" rx="1.1" fill="${BLUE}" opacity=".9"/>
    <path d="M-60 8 L56 8 L52 11 L-58 11 Z" fill="${NAVY_DARK}" stroke="${WHITE}" stroke-opacity=".45" stroke-width="1"/>

    <!-- body: gearbox, engine cover, airbox, cockpit, nose -->
    <path d="M-62 7 L-62 -5 L-42 -8 C-30 -11 -20 -20 -7 -21 L0 -21 L5 -12 L22 -10
             C35 -9 47 -5 58 -1 L66 3 L64 7 Z"
          fill="url(#${id("car-body")})" stroke="${WHITE}" stroke-width="1.5" stroke-linejoin="round"/>
    <!-- glossy highlight along the top -->
    <path d="M-40 -9 C-29 -12 -20 -19 -8 -20 L-1 -20" fill="none" stroke="#8FB0FF" stroke-opacity=".55" stroke-width="1.2"/>

    <!-- sidepod flash and engine-cover stripe -->
    <path d="M-50 5 L-45 -2 L28 -5 L44 -1 L38 5 Z" fill="${RED}"/>
    <path d="M-36 1 L32 -2 L36 0 L-34 3 Z" fill="${YELLOW}" opacity=".9"/>
    <path d="M-42 -8 C-30 -11 -20 -20 -7 -21" fill="none" stroke="${YELLOW}" stroke-width="2"/>

    <!-- nose tip -->
    <path d="M55 -2 L66 3 L64 7 L52 7 Z" fill="${YELLOW}"/>

    <!-- driver and halo -->
    <circle cx="11" cy="-13.5" r="5.2" fill="${YELLOW}"/>
    <rect x="12" y="-15.5" width="5" height="2.6" rx="1" fill="${NAVY_DARK}"/>
    <path d="M3 -13 C9 -22 22 -20 27 -11" fill="none" stroke="#D5DBEE" stroke-width="2.4" stroke-linecap="round"/>

    <!-- race number on the engine cover -->
    <text data-car-number x="-18" y="-5" font-size="11.5" font-weight="700" font-style="italic"
          text-anchor="middle" fill="${WHITE}">${raceNumber}</text>

    <!-- wheels: dark tyres, blue sidewall band, navy rims -->
    <g fill="#06070C" stroke="${WHITE}" stroke-opacity=".35" stroke-width="1.2">
      <circle cx="-43" cy="4" r="12.5"/>
      <circle cx="43" cy="5.5" r="11"/>
    </g>
    <g fill="none" stroke="${BLUE}" stroke-width="1.6">
      <circle cx="-43" cy="4" r="9.2"/>
      <circle cx="43" cy="5.5" r="8"/>
    </g>
    <g fill="#1B2A70" stroke="${YELLOW}" stroke-width="1.1">
      <circle cx="-43" cy="4" r="5.2"/>
      <circle cx="43" cy="5.5" r="4.5"/>
    </g>

    <!-- front wing -->
    <path d="M47 11 L74 11 L74 15 L49 15 Z" fill="${RED}"/>
    <rect x="68" y="4" width="6" height="11" fill="url(#${id("car-body")})" stroke="${WHITE}" stroke-width="1.1"/>
  </g>`;
}
