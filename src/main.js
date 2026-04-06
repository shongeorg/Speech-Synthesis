import './style.css';
import { faker } from '@faker-js/faker';

console.log("🚀 СКРИПТ ЗАПУЩЕНО");

const synth = window.speechSynthesis;
const inputForm = document.querySelector("#tts-form");
const inputDiv = document.querySelector("#tts-input");
const googleSelect = document.querySelector("#google-voices");
const systemSelect = document.querySelector("#system-voices");
const speakBtn = document.querySelector("#speak-btn");
const stopBtn = document.querySelector("#stop-btn");
const genBtn = document.querySelector("#gen-btn");

let voices = [];
let lastUsedSelect = googleSelect;

const speechHighlight = new Highlight();
if (CSS.highlights) {
  CSS.highlights.set("speech-now", speechHighlight);
}

function findRange(root, charIndex, charLength) {
  let currentIndex = 0;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node;
  while (node = walker.nextNode()) {
    const len = node.textContent.length;
    if (charIndex >= currentIndex && charIndex < currentIndex + len) {
      const start = charIndex - currentIndex;
      const range = new Range();
      range.setStart(node, start);
      range.setEnd(node, Math.min(start + charLength, len));
      return range;
    }
    currentIndex += len;
  }
  return null;
}

function gen() {
  reset();
  inputDiv.innerText = faker.hacker.phrase();
}

function loadVoices() {
  voices = synth.getVoices();
  if (!voices.length) return;
  googleSelect.innerHTML = "";
  systemSelect.innerHTML = "";
  voices.forEach(v => {
    const opt = document.createElement("option");
    opt.textContent = `${v.name} (${v.lang})`;
    opt.dataset.name = v.name;
    if (v.name.includes('Google') || !v.localService) {
      googleSelect.appendChild(opt);
    } else {
      systemSelect.appendChild(opt);
    }
  });
  console.log("🎤 Голоси оновлено:", voices.length);
}

function reset() {
  synth.cancel();
  speechHighlight.clear();
  stopBtn.classList.remove("speaking");
  speakBtn.disabled = false;
}

googleSelect.onchange = () => {
  googleSelect.classList.add("active-select");
  systemSelect.classList.remove("active-select");
  lastUsedSelect = googleSelect;
};

systemSelect.onchange = () => {
  systemSelect.classList.add("active-select");
  googleSelect.classList.remove("active-select");
  lastUsedSelect = systemSelect;
};

genBtn.onclick = gen;
stopBtn.onclick = reset;

if (synth.onvoiceschanged !== undefined) synth.onvoiceschanged = loadVoices;

loadVoices();
gen();

inputForm.onsubmit = (e) => {
  e.preventDefault();
  const text = inputDiv.innerText.trim();
  if (!text) return;

  reset();

  const ut = new SpeechSynthesisUtterance(text);
  const selName = lastUsedSelect.selectedOptions[0]?.dataset.name;
  ut.voice = voices.find(v => v.name === selName);

  console.log("▶️ Старт:", ut.voice?.name);

  ut.onboundary = (event) => {
    if (event.name === 'word') {
      console.log("📍 Слово:", event.charIndex);
      const range = findRange(inputDiv, event.charIndex, event.charLength);
      if (range) {
        speechHighlight.clear();
        speechHighlight.add(range);
      }
    }
  };

  ut.onstart = () => stopBtn.classList.add("speaking");
  ut.onend = reset;
  ut.onerror = reset;

  synth.speak(ut);
};