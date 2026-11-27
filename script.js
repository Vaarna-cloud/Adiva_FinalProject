const TRACKS = [
  { id: 1, title: "Hujan di Margonda", artist: "Senja Digital", genre: "Lo-fi", dur: 154, hue: 255, bpm: 72 },
  { id: 2, title: "Kode Pagi", artist: "Byte & Bunga", genre: "Lo-fi", dur: 185, hue: 190, bpm: 78 },
  { id: 3, title: "Kereta Terakhir", artist: "Nara", genre: "Indie", dur: 228, hue: 285, bpm: 92 },
  { id: 4, title: "Warna Sore", artist: "Laut Jingga", genre: "Akustik", dur: 192, hue: 25, bpm: 84 },
  { id: 5, title: "Langkah Kecil", artist: "Dini Arka", genre: "Pop", dur: 210, hue: 335, bpm: 110 },
  { id: 6, title: "Satu Cangkir Lagi", artist: "Teras Sunyi", genre: "Akustik", dur: 178, hue: 45, bpm: 80 },
  { id: 7, title: "Deadline Disko", artist: "Pixel Pasar", genre: "Pop", dur: 201, hue: 310, bpm: 124 },
  { id: 8, title: "Lampu Kota", artist: "Nara", genre: "Indie", dur: 242, hue: 215, bpm: 96 }
];

let nextId = Math.max(...TRACKS.map(t => t.id)) + 1;

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

function store(key, value) {
  try {
    if (value === undefined) return localStorage.getItem(key);
    localStorage.setItem(key, value);
  } catch (e) { return null; }
}

function fmt(sec) {
  sec = Math.max(0, Math.floor(sec));
  return Math.floor(sec / 60) + ":" + String(sec % 60).padStart(2, "0");
}

let toastTimer;
function showToast(message) {
  const toast = $("#toast");
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2200);
}

function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  const dark = theme === "dark";
  const btn = $("#themeToggle");
  if (!btn) return;
  $("#themeIcon").textContent = dark ? "☀️" : "🌙";
  btn.setAttribute("aria-pressed", dark);
  btn.setAttribute("aria-label", dark ? "Ganti ke mode terang" : "Ganti ke mode gelap");
}

function initTheme() {
  const saved = store("theme");
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  applyTheme(saved || (prefersDark ? "dark" : "light"));

  $("#themeToggle")?.addEventListener("click", () => {
    const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    applyTheme(next);
    store("theme", next);
  });
}

function initNav() {
  const toggle = $("#menuToggle");
  const nav = $("#siteNav");
  if (!toggle || !nav) return;

  const setOpen = open => {
    nav.classList.toggle("open", open);
    toggle.setAttribute("aria-expanded", open);
    toggle.setAttribute("aria-label", open ? "Tutup menu navigasi" : "Buka menu navigasi");
  };

  toggle.addEventListener("click", () => setOpen(!nav.classList.contains("open")));
  $$("a", nav).forEach(a => a.addEventListener("click", () => setOpen(false)));
  document.addEventListener("keydown", e => { if (e.key === "Escape") setOpen(false); });

  const sections = $$("main section[id]");
  if (sections.length && "IntersectionObserver" in window) {
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        $$("a", nav).forEach(a => a.classList.toggle("active", a.getAttribute("href") === "#" + entry.target.id));
      });
    }, { rootMargin: "-45% 0px -50% 0px" });
    sections.forEach(s => observer.observe(s));
  }
}

const state = {
  current: null,
  playing: false,
  elapsed: 0,
  shuffle: false,
  filter: "semua",
  query: "",
  favs: new Set()
};
try { JSON.parse(store("favs") || "[]").forEach(id => state.favs.add(id)); } catch (e) { /* abaikan */ }

let progressTimer = null;

function visibleTracks() {
  const q = state.query.trim().toLowerCase();
  return TRACKS.filter(t => {
    const byGenre = state.filter === "semua" ? true
      : state.filter === "favorit" ? state.favs.has(t.id)
      : t.genre === state.filter;
    const byQuery = !q || t.title.toLowerCase().includes(q) || t.artist.toLowerCase().includes(q);
    return byGenre && byQuery;
  });
}

let audioCtx = null, masterGain = null, noteTimer = null, noteStep = 0;
const SCALE = [0, 3, 5, 7, 10, 12, 15];

function ensureAudio() {
  if (audioCtx) return;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return;
  audioCtx = new Ctx();
  masterGain = audioCtx.createGain();
  masterGain.connect(audioCtx.destination);
  setVolume($("#volume") ? $("#volume").value : 40);
}

let volumeValue = 40;
let audioEl = null;

function setVolume(v) {
  volumeValue = Number(v);
  if (masterGain) masterGain.gain.value = (volumeValue / 100) * 0.35;
  if (audioEl) audioEl.volume = volumeValue / 100;
}

function playNote(freq, length) {
  const osc = audioCtx.createOscillator();
  const env = audioCtx.createGain();
  osc.type = "triangle";
  osc.frequency.value = freq;
  const t = audioCtx.currentTime;
  env.gain.setValueAtTime(0, t);
  env.gain.linearRampToValueAtTime(1, t + 0.02);
  env.gain.exponentialRampToValueAtTime(0.001, t + length);
  osc.connect(env);
  env.connect(masterGain);
  osc.start(t);
  osc.stop(t + length + 0.05);
}

function startFile(track, restart) {
  if (!audioEl) {
    audioEl = new Audio();
    audioEl.addEventListener("ended", () => step(1));
    audioEl.addEventListener("error", () => {
      pause();
      showToast("File audio tidak bisa dibuka. Cek nama file dan lokasinya.");
    });
    audioEl.addEventListener("loadedmetadata", () => {
      const t = state.current;
      if (t && t.src && isFinite(audioEl.duration)) { t.dur = audioEl.duration; updatePlayerUI(); }
    });
  }
  audioEl.volume = volumeValue / 100;
  if (audioEl.dataset.src !== track.src) {
    audioEl.src = track.src;
    audioEl.dataset.src = track.src;
  } else if (restart) {
    audioEl.currentTime = 0;
  }
  audioEl.play().catch(() => {});
}

function startSound(track, restart = true) {
  stopSound();
  if (track.src) return startFile(track, restart);
  ensureAudio();
  if (!audioCtx) return;
  if (audioCtx.state === "suspended") audioCtx.resume();
  const base = 130.81 * Math.pow(2, ((track.id * 2) % 12) / 12);
  const beatMs = (60 / track.bpm) * 500;
  noteStep = 0;
  const tick = () => {
    const degree = SCALE[(noteStep * 3 + track.id) % SCALE.length];
    const octave = noteStep % 8 === 0 ? 1 : 2;
    playNote(base * octave * Math.pow(2, degree / 12), beatMs / 1000 * 1.8);
    noteStep++;
  };
  tick();
  noteTimer = setInterval(tick, beatMs);
}

function stopSound() {
  clearInterval(noteTimer);
  noteTimer = null;
  if (audioEl) audioEl.pause();
}

function playTrack(track) {
  state.current = track;
  state.elapsed = 0;
  state.playing = true;
  startSound(track);
  startProgress();
  updatePlayerUI();
}

function pause() {
  state.playing = false;
  stopSound();
  clearInterval(progressTimer);
  updatePlayerUI();
}

function resume() {
  state.playing = true;
  startSound(state.current, false);
  startProgress();
  updatePlayerUI();
}

function togglePlay() {
  if (!state.current) {
    const list = visibleTracks();
    if (!list.length) return showToast("Tidak ada lagu untuk diputar");
    return playTrack(list[0]);
  }
  state.playing ? pause() : resume();
}

function step(direction) {
  const list = visibleTracks();
  if (!list.length) return showToast("Tidak ada lagu untuk diputar");
  if (state.shuffle && list.length > 1) {
    let pick;
    do { pick = list[Math.floor(Math.random() * list.length)]; } while (pick === state.current);
    return playTrack(pick);
  }
  const i = list.indexOf(state.current);
  const next = i === -1 ? 0 : (i + direction + list.length) % list.length;
  playTrack(list[next]);
}

function startProgress() {
  clearInterval(progressTimer);
  progressTimer = setInterval(() => {
    if (state.current.src && audioEl) {
      state.elapsed = audioEl.currentTime;
      updateProgressUI();
      return;
    }
    state.elapsed += 0.25;
    if (state.elapsed >= state.current.dur) return step(1);
    updateProgressUI();
  }, 250);
}

function seekTo(sec) {
  state.elapsed = sec;
  if (state.current && state.current.src && audioEl) audioEl.currentTime = sec;
}

function updateProgressUI() {
  const bar = $("#seekBar");
  if (!bar || !state.current) return;
  bar.value = Math.floor(state.elapsed);
  $("#timeNow").textContent = fmt(state.elapsed);
}

function updatePlayerUI() {
  const t = state.current;
  if (!$("#player")) return;

  if (t) {
    $("#pTitle").textContent = t.title;
    $("#pArtist").textContent = t.artist + " · " + t.genre;
    $("#pCover").style.setProperty("--h", t.hue);
    $("#seekBar").max = Math.floor(t.dur) || 100;
    $("#timeTotal").textContent = t.dur ? fmt(t.dur) : "--:--";

    $("#nowLabel").textContent = state.playing ? "Sedang diputar" : "Dijeda";
    $("#nowTitle").textContent = t.title;
    $("#nowArtist").textContent = t.artist;
    $("#disc").style.setProperty("--h", t.hue);
  }

  const btn = $("#playBtn");
  btn.textContent = state.playing ? "⏸" : "▶";
  btn.setAttribute("aria-label", state.playing ? "Jeda" : "Putar");
  $("#disc").classList.toggle("playing", state.playing);
  $("#heroEq").classList.toggle("playing", state.playing);
  updateProgressUI();
  markCurrentRow();
}

function markCurrentRow() {
  $$(".track").forEach(li => {
    const isCur = !!state.current && Number(li.dataset.id) === state.current.id;
    li.classList.toggle("is-current", isCur);
    $(".track-no", li).textContent = isCur && state.playing ? "♪" : li.dataset.no;
  });
}

function renderList() {
  const list = $("#trackList");
  if (!list) return;
  const items = visibleTracks();
  list.innerHTML = "";

  $("#listSummary").textContent = items.length + " lagu" + (state.query ? " untuk \"" + state.query + "\"" : "");
  $("#favCount").textContent = state.favs.size;

  if (!items.length) {
    const empty = document.createElement("li");
    empty.className = "list-empty";
    empty.textContent = state.filter === "favorit"
      ? "Belum ada favorit. Tekan ikon hati di lagu yang kamu suka."
      : "Lagu tidak ditemukan. Coba kata kunci lain atau pilih genre Semua.";
    list.append(empty);
    return;
  }

  items.forEach((t, i) => {
    const li = document.createElement("li");
    li.className = "track";
    li.dataset.id = t.id;
    li.dataset.no = i + 1;
    li.innerHTML = `
      <span class="track-no"></span>
      <button class="track-play" type="button">
        <span class="cover" aria-hidden="true"></span>
        <span class="track-text">
          <span class="track-title"></span>
          <span class="track-artist"></span>
        </span>
      </button>
      <span class="track-genre"></span>
      <span class="track-dur"></span>
      <button class="like" type="button">♥</button>`;

    $(".cover", li).style.setProperty("--h", t.hue);
    $(".track-title", li).textContent = t.title;
    $(".track-artist", li).textContent = t.artist;
    $(".track-genre", li).textContent = t.genre;
    $(".track-dur", li).textContent = t.dur ? fmt(t.dur) : "--:--";

    const play = $(".track-play", li);
    play.setAttribute("aria-label", "Putar " + t.title + " oleh " + t.artist);
    play.addEventListener("click", () => {
      if (state.current === t) togglePlay(); else playTrack(t);
    });

    const like = $(".like", li);
    const faved = state.favs.has(t.id);
    like.setAttribute("aria-pressed", faved);
    like.setAttribute("aria-label", (faved ? "Hapus dari favorit: " : "Tambah ke favorit: ") + t.title);
    like.addEventListener("click", () => toggleFav(t));

    list.append(li);
  });
  markCurrentRow();
}

function toggleFav(t) {
  if (state.favs.has(t.id)) {
    state.favs.delete(t.id);
    showToast("Dihapus dari favorit");
  } else {
    state.favs.add(t.id);
    showToast(t.title + " masuk favorit");
  }
  store("favs", JSON.stringify([...state.favs]));
  renderList();
}

function loadDuration(t) {
  const a = new Audio();
  a.preload = "metadata";
  a.addEventListener("loadedmetadata", () => {
    if (isFinite(a.duration)) { t.dur = a.duration; renderList(); }
  });
  a.src = t.src;
}

function initPlayer() {
  if (!$("#player")) return;

  renderList();
  TRACKS.filter(t => t.src).forEach(loadDuration);

  $("#playBtn").addEventListener("click", togglePlay);
  $("#nextBtn").addEventListener("click", () => step(1));
  $("#prevBtn").addEventListener("click", () => {
    if (state.current && state.elapsed > 3) { seekTo(0); updateProgressUI(); } else step(-1);
  });
  $("#shuffleBtn").addEventListener("click", e => {
    state.shuffle = !state.shuffle;
    e.currentTarget.setAttribute("aria-pressed", state.shuffle);
    showToast(state.shuffle ? "Acak aktif" : "Acak nonaktif");
  });

  $("#seekBar").addEventListener("input", e => {
    if (!state.current) { e.target.value = 0; return; }
    seekTo(Number(e.target.value));
    $("#timeNow").textContent = fmt(state.elapsed);
  });
  $("#volume").addEventListener("input", e => setVolume(e.target.value));

  $("#playAll").addEventListener("click", () => {
    const list = visibleTracks();
    if (list.length) playTrack(list[0]);
  });
  $("#shuffleAll").addEventListener("click", () => {
    state.shuffle = true;
    $("#shuffleBtn").setAttribute("aria-pressed", "true");
    const list = visibleTracks();
    if (list.length) playTrack(list[Math.floor(Math.random() * list.length)]);
  });

  $("#searchInput").addEventListener("input", e => {
    state.query = e.target.value;
    renderList();
  });

  $$(".chip").forEach(chip => {
    chip.addEventListener("click", () => {
      $$(".chip").forEach(c => {
        const active = c === chip;
        c.classList.toggle("is-active", active);
        c.setAttribute("aria-pressed", active);
      });
      state.filter = chip.dataset.filter;
      renderList();
    });
  });
}

function initForm() {
  const form = $("#songForm");
  if (!form) return;

  const rules = {
    judul: v => v.trim().length >= 2 ? "" : "Isi judul lagu minimal 2 huruf.",
    artis: v => v.trim().length >= 2 ? "" : "Isi nama artis minimal 2 huruf.",
    genre: v => v ? "" : "Pilih salah satu genre.",
    berkas: (v, input) => !input.files[0] || input.files[0].type.startsWith("audio/") ? "" : "File harus berupa audio (mp3, wav, dan sejenisnya)."
  };

  const check = name => {
    const input = form.elements[name];
    const msg = rules[name](input.value, input);
    $("#" + name + "Error").textContent = msg;
    input.closest(".field").classList.toggle("invalid", !!msg);
    input.setAttribute("aria-invalid", !!msg);
    return !msg;
  };

  Object.keys(rules).forEach(name => {
    const input = form.elements[name];
    input.addEventListener("blur", () => check(name));
    input.addEventListener("input", () => {
      if (input.closest(".field").classList.contains("invalid")) check(name);
    });
  });

  form.addEventListener("submit", e => {
    e.preventDefault();
    const status = $("#formStatus");
    const valid = Object.keys(rules).map(check).every(Boolean);
    if (!valid) {
      status.textContent = "Periksa kolom yang ditandai merah.";
      return;
    }
    const track = {
      id: nextId++,
      title: form.elements.judul.value.trim(),
      artist: form.elements.artis.value.trim(),
      genre: form.elements.genre.value,
      dur: 150 + Math.floor(Math.random() * 100),
      hue: Math.floor(Math.random() * 360),
      bpm: 70 + Math.floor(Math.random() * 60)
    };
    const file = form.elements.berkas.files[0];
    if (file) {
      track.src = URL.createObjectURL(file);
      track.dur = 0;
      loadDuration(track);
    }
    TRACKS.push(track);
    renderList();
    status.textContent = "\"" + track.title + "\" sudah masuk ke playlist.";
    showToast("Lagu baru ditambahkan");
    form.reset();
  });
}

document.addEventListener("DOMContentLoaded", () => {
  const year = $("#year");
  if (year) year.textContent = new Date().getFullYear();
  initTheme();
  initNav();
  initPlayer();
  initForm();
});