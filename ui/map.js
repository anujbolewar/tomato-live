// Schematic roads in an 800 × 450 design space. All markers follow the same paths.
export const routes = [
  "M130 277 L206 256 239 206 329 206 367 162 473 162 507 111 644 111",
  "M640 329 L566 309 519 252 473 162 368 162 325 103 209 70",
  "M84 158 L158 176 239 206 329 206 357 274 417 348 500 371",
  "M362 401 L417 348 483 298 566 309 640 329 718 259 737 194",
  "M163 94 L209 70 325 103 367 162 415 97 454 38 565 49",
  "M697 189 L621 201 558 181 473 162 519 252 483 298 417 348",
  "M279 349 L303 292 357 274 329 206 239 206 193 134 163 94",
  "M689 382 L640 329 566 309 519 252 621 201 644 111 706 56",
];
const roads = [
  "M-10 124L84 158 107 224 130 277 162 366 224 480",
  "M-20 325L130 277 167 270 220 346 279 349 362 401 425 465",
  "M640 329L684 458",
  "M-15 37L163 94 193 134 325 103 352 46 349 -10",
  "M-10 229L107 224 158 176 193 134 209 70 239 -10",
  "M283 464L279 349 220 346 206 256 303 292 357 274 519 252 797 323",
  "M-10 390L162 366 220 346 206 256 158 176",
  "M325 103L415 97 507 111 565 49 615 -10",
  "M415 97L473 162 437 212 357 274",
  "M454 38L411 -10",
  "M303 292L239 206 277 138 325 103",
  "M507 111L558 181 519 252",
  "M644 111L751 133 815 100",
  "M737 194L818 183",
  "M562 472L566 309 621 201 640 329 830 389",
  "M329 206L437 212 519 252",
  "M718 259L802 279",
  "M500 371L475 461M500 371L566 309",
  "M706 56L736 -10",
  "M706 56L818 54",
  "M165 94L114 -8",
];
export function city() {
  const grids = [
    [-100, -85, 420, 267, 17],
    [276, -60, 290, 220, 9],
    [551, -90, 410, 263, -12],
    [-50, 164, 355, 380, -18],
    [290, 147, 263, 368, 0],
    [548, 170, 382, 359, 17],
  ];
  const green = [
    "M-10 8L118 36 152 89 120 119 63 99 -10 92Z",
    "M334 107L407 101 367 154Z",
    "M384 169L462 169 434 204 341 201Z",
    "M561 187L612 202 524 244Z",
    "M144 281L200 264 213 342 166 362Z",
    "M365 408L423 355 494 375 468 451 429 455Z",
    "M706 330L757 309 813 335 820 366Z",
    "M585 24L643 38 677 -10 611 -5Z",
  ];
  const labels = [
    [108, 59, "SHIVAJI NAGAR"],
    [363, 57, "ULSOOR"],
    [642, 156, "INDIRANAGAR"],
    [281, 174, "M.G. ROAD"],
    [101, 323, "RICHMOND TOWN"],
    [323, 374, "KORAMANGALA"],
    [657, 416, "DOMLUR"],
    [753, 232, "HAL"],
    [434, 237, "AUSTIN TOWN"],
  ];
  return (
    '<svg viewBox="0 0 800 450" preserveAspectRatio="none" aria-hidden="true"><defs>' +
    grids
      .map(
        ([x, y, w, h, a], i) =>
          '<pattern id="b' +
          i +
          '" width="64" height="47" patternUnits="userSpaceOnUse" patternTransform="rotate(' +
          a +
          ')"><rect width="64" height="47" fill="#fffefa"/><g fill="#ebeae4"><rect x="1" y="1" width="29" height="20" rx="3"/><rect x="33" y="1" width="29" height="20" rx="3"/><rect x="1" y="24" width="41" height="21" rx="3"/><rect x="45" y="24" width="17" height="21" rx="3"/></g><path d="M4 18V5H26M37 17V6H56M6 29H28V41M50 40V28" fill="none" stroke="#e3e2dc" stroke-width="4"/></pattern>',
      )
      .join("") +
    "</defs>" +
    grids
      .map(
        ([x, y, w, h], i) =>
          '<rect x="' +
          x +
          '" y="' +
          y +
          '" width="' +
          w +
          '" height="' +
          h +
          '" fill="url(#b' +
          i +
          ')"/>',
      )
      .join("") +
    green
      .map(
        (d) =>
          '<path d="' +
          d +
          '" fill="#c3e3bb" stroke="#d7ebcc" stroke-width="4"/>',
      )
      .join("") +
    '<path d="M-5 245Q55 221 94 302T213 395T343 421L444 461M812 1Q762 74 751 120T733 215" fill="none" stroke="#a8d7e9" stroke-width="8"/>' +
    '<path fill="#a6d7eb" stroke="#d3ebee" stroke-width="5" d="M456 3Q492 15 471 46T491 86Q526 99 533 61L562 28 541 5Z M716 124Q690 146 717 168T766 217L783 180Q764 162 789 130Z M60 356Q123 316 119 356T138 423L70 410Z"/>' +
    [
      ["#dedbd1", 10],
      ["#fffefa", 7],
    ]
      .map(
        ([color, w]) =>
          '<g stroke="' +
          color +
          '" stroke-width="' +
          w +
          '" fill="none" stroke-linejoin="round">' +
          [...roads, ...routes]
            .map(
              (d, i) =>
                '<path d="' +
                d +
                '" ' +
                (i >= roads.length ? 'stroke-width="' + (w + 3) + '"' : "") +
                "/>",
            )
            .join("") +
          "</g>",
      )
      .join("") +
    '<g font-size="12" font-weight="600" text-anchor="middle" letter-spacing="1.2" fill="#787f81" stroke="#faf9f2" stroke-width="3" paint-order="stroke">' +
    labels
      .map(([x, y, t]) => '<text x="' + x + '" y="' + y + '">' + t + "</text>")
      .join("") +
    "</g>" +
    routes
      .map(
        (d, i) =>
          '<path id="path' +
          i +
          '" d="' +
          d +
          '" fill="none" stroke="none" stroke-linejoin="round" stroke-linecap="round"/>',
      )
      .join("") +
    '<path id="halo" fill="none" stroke="white" stroke-width="9" stroke-linejoin="round"/><path id="line" fill="none" stroke="#ef4733" stroke-width="5" stroke-linejoin="round"/><path id="trail" fill="none" stroke="#fff" stroke-width="2" stroke-dasharray="3 15"/></svg>'
  );
}
