import React, { useEffect, useRef, useState } from "react";
import { Glass, Button, Sheet, SegmentedControl } from "glisse";
import { Moon, Sun, LocateFixed, Settings2 } from "lucide-react";
import { createScene } from "./city.js";

// 橋本駅南口・鳥の視点
// PLATEAU実形状の街を夕方/夜の光で。ドラッグで見回し、ピンチ/ホイールで寄る。
const FOG_ITEMS = [
  { value: "none", label: "なし" },
  { value: "thin", label: "薄い" },
  { value: "standard", label: "標準" },
  { value: "thick", label: "濃い" },
];

export default function App() {
  const canvasRef = useRef(null);
  const sceneRef = useRef(null);
  const [night, setNight] = useState(false);
  const [hintGone, setHintGone] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [fog, setFog] = useState(
    () => localStorage.getItem("hb-fog") || "standard");

  useEffect(() => {
    let disposed = false;
    createScene(canvasRef.current).then((s) => {
      if (disposed) { s.dispose(); return; }
      sceneRef.current = s;
      s.setFog(localStorage.getItem("hb-fog") || "standard");
    }).catch((e) => console.error(e));
    return () => { disposed = true; sceneRef.current?.dispose(); };
  }, []);

  const toggleNight = () => {
    setNight((v) => {
      sceneRef.current?.setNight(!v);
      return !v;
    });
  };

  const changeFog = (value) => {
    setFog(value);
    localStorage.setItem("hb-fog", value);
    sceneRef.current?.setFog(value);
  };

  return (
    <div className={`hb-app${night ? " hb-night" : ""}`}>
      <canvas
        ref={canvasRef}
        className="hb-canvas"
        aria-label="橋本駅南口の街並み。ドラッグで視点を動かせます"
        onPointerDown={() => setHintGone(true)}
      />
      <header className="hb-head">
        <h1>橋本・南口</h1>
        <p className={hintGone ? "hb-hint hb-hint-gone" : "hb-hint"}>
          ドラッグで見回す
        </p>
      </header>
      <div className="hb-bar-wrap">
        <Glass className="hb-bar" aria-label="操作">
          <Button
            size="md"
            onClick={toggleNight}
            aria-pressed={night}
            aria-label={night ? "夕方に戻す" : "夜にする"}
          >
            {night
              ? <Sun size={18} strokeWidth={1.8} aria-hidden="true" />
              : <Moon size={18} strokeWidth={1.8} aria-hidden="true" />}
            {night ? "夕方" : "夜"}
          </Button>
          <Button
            size="md"
            onClick={() => setSettingsOpen(true)}
            aria-label="設定を開く"
          >
            <Settings2 size={18} strokeWidth={1.8} aria-hidden="true" />
            設定
          </Button>
          <Button
            size="md"
            onClick={() => sceneRef.current?.reset()}
            aria-label="視点を戻す"
          >
            <LocateFixed size={18} strokeWidth={1.8} aria-hidden="true" />
            戻す
          </Button>
        </Glass>
      </div>
      <Sheet
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        title="設定"
        closeButton
        className="hb-sheet"
      >
        <div className="hb-sheet-body">
          <div className="hb-setting-row">
            <span className="hb-setting-label" id="hb-fog-label">霧の濃さ</span>
            <SegmentedControl
              items={FOG_ITEMS}
              value={fog}
              onValueChange={changeFog}
              size="lg"
              aria-labelledby="hb-fog-label"
              className="hb-fog-seg"
            />
          </div>
          <p className="hb-credit">
            出典：国土交通省 Project PLATEAU（相模原市 3D都市モデル）
            <br />
            政府標準利用規約（CC BY 4.0互換）に基づき利用
          </p>
        </div>
      </Sheet>
    </div>
  );
}
