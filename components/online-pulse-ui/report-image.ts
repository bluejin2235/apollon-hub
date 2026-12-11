const SVG_NS = "http://www.w3.org/2000/svg";
const WIDTH = 880;
const FONT = "Malgun Gothic, Apple SD Gothic Neo, sans-serif";
const PADDING = 36;

export async function downloadReport(report: HTMLElement) {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) throw new Error("이미지 작업 공간을 만들 수 없습니다.");
  const svg = document.createElementNS(SVG_NS, "svg");
  const background = document.createElementNS(SVG_NS, "rect");
  background.setAttribute("width", "100%");
  background.setAttribute("height", "100%");
  background.setAttribute("fill", "#fff");
  svg.append(background);
  let y = PADDING;

  const rows = report.innerText.split(/\n+/).map((line) => line.trim()).filter(Boolean);
  rows.forEach((line, index) => {
    const size = index === 0 ? 28 : 17;
    const weight = index === 0 ? "700" : "400";
    context.font = weight + " " + size + "px " + FONT;
    function addLine(value: string) {
      y += size + 9;
      const text = document.createElementNS(SVG_NS, "text");
      text.setAttribute("x", String(PADDING));
      text.setAttribute("y", String(y));
      text.setAttribute("font-family", FONT);
      text.setAttribute("font-size", String(size));
      text.setAttribute("font-weight", weight);
      text.setAttribute("fill", "#172033");
      text.textContent = value.trim();
      svg.append(text);
    }
    let current = "";
    for (const character of line) {
      if (context.measureText(current + character).width > WIDTH - 2 * PADDING) {
        addLine(current);
        current = "";
      }
      current += character;
    }
    if (current) addLine(current);
  });

  const height = y + PADDING;
  svg.setAttribute("width", String(WIDTH));
  svg.setAttribute("height", String(height));
  const svgUrl = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const image = new Image();
    image.src = svgUrl;
    await image.decode();
    canvas.width = WIDTH * 2;
    canvas.height = height * 2;
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const png = await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("이미지를 만들 수 없습니다."));
    }, "image/png"));
    const downloadUrl = URL.createObjectURL(png);
    const link = document.createElement("a");
    link.href = downloadUrl;
    link.download = "측정-주간-리포트.png";
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}
