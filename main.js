/* Melt-Align-Freeze · PM 공정 순서 — 3D 장비 + PM 6단계
 * 단위: three.js 1 = 실제 10 mm. Gap(히터–샤워헤드 간격)은 보기 쉽게 과장.
 * 일반 스크립트에서 dynamic import → file:// 로 더블클릭해서 열어도 동작.
 */
(async function () {
  'use strict';

  let THREE, OrbitControls;
  try {
    if (location.protocol === 'file:') {
      // 파일을 더블클릭해 연 경우: 브라우저가 모듈을 막으므로 같은 three.js 의 일반 스크립트판을 씀
      await new Promise((ok, fail) => {
        const sc = document.createElement('script');
        sc.src = 'vendor/three.classic.min.js';
        sc.onload = ok; sc.onerror = fail;
        document.head.appendChild(sc);
      });
      THREE = window.THREE; OrbitControls = THREE.OrbitControls;
    } else {
      THREE = await import('three');
      ({ OrbitControls } = await import('three/addons/controls/OrbitControls.js'));
    }
  } catch (err) {
    console.error('three.js 로드 실패', err);
    document.getElementById('stageFallback').hidden = false;
    return;
  }

  const canvas = document.getElementById('scene');
  const stage = canvas.parentElement;
  const $ = id => document.getElementById(id);
  const lowEnd = window.matchMedia('(max-width: 820px)').matches || (navigator.hardwareConcurrency || 8) <= 4;

  /* ---------- 기본 장면 ---------- */
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, lowEnd ? 1.5 : 2));
  renderer.shadowMap.enabled = !lowEnd;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 0.5, 400);
  camera.position.set(56, 16, 64);

  const controls = new OrbitControls(camera, canvas);
  controls.target.set(0, -6, 0);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.minDistance = 25;
  controls.maxDistance = 110;

  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f86, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(25, 40, 20);
  sun.castShadow = !lowEnd;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30 });
  scene.add(sun);

  /* ---------- 재질 ---------- */
  const M = {
    steel:   new THREE.MeshStandardMaterial({ color: 0xb9bec2, metalness: 0.6, roughness: 0.35 }),
    dark:    new THREE.MeshStandardMaterial({ color: 0x4a5056, metalness: 0.4, roughness: 0.5 }),
    aln:     new THREE.MeshStandardMaterial({ color: 0xd9d4c7, roughness: 0.55 }),       // AlN 히터
    shower:  new THREE.MeshStandardMaterial({ color: 0x9fa7ad, metalness: 0.7, roughness: 0.3 }),
    glass:   new THREE.MeshStandardMaterial({ color: 0xaab4bb, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false }),
    floor:   new THREE.MeshStandardMaterial({ color: 0x8d949a, transparent: true, opacity: 0.55, depthWrite: false }),
    alloy:   new THREE.MeshStandardMaterial({ color: 0x8e9399, metalness: 0.5, roughness: 0.45, emissive: 0x000000 }), // 고체=회색
    ball:    new THREE.MeshStandardMaterial({ color: 0xe6e8ea, metalness: 0.9, roughness: 0.15 }),
    coil:    new THREE.MeshStandardMaterial({ color: 0x6f757a, metalness: 0.5, roughness: 0.4, emissive: 0x000000 }),
    cooling: new THREE.MeshStandardMaterial({ color: 0x2f7fa8, metalness: 0.3, roughness: 0.4 }),
    pinAlign:new THREE.MeshStandardMaterial({ color: 0xff7a12, metalness: 0.3, roughness: 0.35, emissive: 0xff5a00, emissiveIntensity: 0.35 }),
    jig:     new THREE.MeshStandardMaterial({ color: 0x3d4247, metalness: 0.5, roughness: 0.4 }),
    sensor:  new THREE.MeshStandardMaterial({ color: 0x2b6cb0, roughness: 0.5 }),
  };

  /* ---------- 도형 도우미 ---------- */
  function cyl(r, h, mat, { y = 0, open = false, seg = 48, rBottom = r } = {}) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, rBottom, h, seg, 1, open), mat);
    m.position.y = y;
    m.castShadow = m.receiveShadow = true;
    return m;
  }
  function torus(R, tube, mat, y = 0) {
    const m = new THREE.Mesh(new THREE.TorusGeometry(R, tube, 12, 64), mat);
    m.rotation.x = Math.PI / 2;
    m.position.y = y;
    m.castShadow = true;
    return m;
  }
  function sphere(r, mat) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 16), mat);
    m.castShadow = true;
    return m;
  }
  const polar = (r, deg) => [r * Math.cos(deg * Math.PI / 180), r * Math.sin(deg * Math.PI / 180)];
  // 회전 기준점(pivot)을 가진 그룹: 자식은 "실제 높이(worldY)"로 넣으면 자동으로 상대 위치로 변환
  function pivotGroup(pivotY) {
    const g = new THREE.Group();
    g.position.y = pivotY;
    g.userData.pivotY = pivotY;
    g.place = (mesh, worldY = mesh.position.y) => { mesh.position.y = worldY - pivotY; g.add(mesh); return mesh; };
    return g;
  }

  /* ---------- 치수 (1 = 10 mm) ---------- */
  const D = {
    heaterR: 16.5,          // Ø330 mm
    heaterT: 2.4,
    heaterTop: 0,
    gap: 3.0,               // 표시용 과장 간격
    showerR: 17.2,
  };
  const showerBottom = D.heaterTop + D.gap;

  /* ---------- 공통: 챔버 + 샤워헤드 (고정) ---------- */
  const common = new THREE.Group();
  common.add(cyl(22, 12.5, M.glass, { y: 1.25, open: true, seg: 64 }));          // 챔버 벽
  common.add(cyl(22, 1, M.floor, { y: -5.5, seg: 64 }));                          // 챔버 바닥
  common.add(cyl(22, 0.8, M.glass, { y: 7.9, seg: 64 }));                         // 뚜껑
  const showerhead = cyl(D.showerR, 1.6, M.shower, { y: showerBottom + 0.8, seg: 64 });
  common.add(showerhead);
  common.add(cyl(1.2, 4.6, M.steel, { y: showerBottom + 3.9 }));                  // 가스 인입관
  common.add(cyl(4.6, 0.8, M.cooling, { y: -6.4 }));                              // 수냉 플랜지
  scene.add(common);

  // 히터 + 축 + 벨로즈 를 주어진 pivot 그룹에 붙임
  function addHeaterStack(g, shaftBottomY) {
    g.place(cyl(D.heaterR, D.heaterT, M.aln, { seg: 64 }), D.heaterTop - D.heaterT / 2);
    const shaftTop = D.heaterTop - D.heaterT;
    g.place(cyl(2.5, shaftTop - shaftBottomY, M.steel), (shaftTop + shaftBottomY) / 2);
    for (let i = 0; i < 7; i++) g.place(torus(3.2, 0.35, M.steel), -7.4 - i * 0.62); // 벨로즈
  }

  /* ---------- AFTER: MAF (볼 + 저융점 합금 컵 + 지그) ---------- */
  const after = { group: new THREE.Group() };
  {
    const ballY = -17;
    const asm = pivotGroup(ballY);                                   // 볼 중심을 기준으로 기움
    addHeaterStack(asm, -14.2);               // 축 끝: 컵 뚜껑 안쪽
    after.ball = asm.place(sphere(2, M.ball), ballY);                // 볼 Ø40 (가정)
    asm.place(cyl(1.0, 2.0, M.steel), -15.2);                        // 축 목: 볼 → 축 (위 링 구멍을 지남)
    after.tiltSensor = asm.place(new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.8, 0.8), M.sensor), -11.95);
    after.tiltSensor.position.x = -4.3;                              // 기울기 센서 (축 팔 끝)
    const sArm = asm.place(new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.3, 0.3), M.steel), -11.95);
    sArm.position.x = -3.2;
    // 회전 방지 키: 축의 팔 + 아래로 내린 핀 (고정 브래킷의 세로 홈에 들어감)
    const keyArm = asm.place(new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.4, 0.6), M.dark), -11.95);
    keyArm.position.x = 4.0;
    const keyPin = asm.place(cyl(0.18, 1.1, M.steel, { seg: 12 }), -12.6);
    keyPin.position.x = 5.3;
    after.assembly = asm;
    after.group.add(asm);

    // 컵 (고정, 승강 플레이트와 함께 오르내림). 치수 가정: 컵 Ø90×76, 볼 공간 Ø60 → 반지름 4.5 / 3.0, 높이 7.6
    after.cup = new THREE.Group();
    // 단면 보기: 카메라 쪽(정면 방향 CUT_DIR) 120°를 잘라 내 안이 보이게. 잘린 면은 판으로 막음
    const CUT_DIR = Math.atan2(12, 15), CUT = 120 * Math.PI / 180;
    const TH0 = CUT_DIR + CUT / 2, THL = 2 * Math.PI - CUT;
    const FACES = [CUT_DIR + CUT / 2, CUT_DIR - CUT / 2];
    const noShadow = m => { m.castShadow = m.receiveShadow = false; return m; };
    const cutCyl = (r, h, mat, y, open = false) => {
      const m = noShadow(new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 48, 1, open, TH0, THL), mat));
      m.position.y = y;
      return m;
    };
    const faceOf = (geo, mat, th) => {                               // 잘린 면: 판의 +x = 반지름 방향 θ
      const f = noShadow(new THREE.Mesh(geo, mat));
      f.rotation.y = th - Math.PI / 2;
      return f;
    };
    const ringFlat = (rIn, rOut, mat, y) => {                        // 위·아래 고리 면 (같은 각도만큼 비움)
      const m = noShadow(new THREE.Mesh(new THREE.RingGeometry(rIn, rOut, 48, 1, Math.PI / 2 - TH0 - THL, THL), mat));
      m.rotation.x = Math.PI / 2;
      m.position.y = y;
      return m;
    };
    const cutTube = (rIn, rOut, h, mat, y) => {                      // 두께 있는 통 (단면이 꽉 차 보임)
      const g = new THREE.Group();
      g.add(cutCyl(rOut, h, mat, y, true), cutCyl(rIn, h, mat, y, true),
            ringFlat(rIn, rOut, mat, y + h / 2), ringFlat(rIn, rOut, mat, y - h / 2));
      FACES.forEach(th => {
        const f = faceOf(new THREE.PlaneGeometry(rOut - rIn, h).translate((rIn + rOut) / 2, 0, 0), mat, th);
        f.position.y = y; g.add(f);
      });
      return g;
    };
    const cutLathe = (pts, mat) => {                                 // 단면 모양(r, y)을 돌린 부품 + 잘린 면
      const g = new THREE.Group();
      const v = pts.map(([r, y]) => new THREE.Vector2(r, y));
      g.add(noShadow(new THREE.Mesh(new THREE.LatheGeometry([...v, v[0]], 48, TH0, THL), mat)));
      const shape = new THREE.Shape(v);
      FACES.forEach(th => g.add(faceOf(new THREE.ShapeGeometry(shape), mat, th)));
      return g;
    };
    const ballArc = (y0, y1, n = 8) => Array.from({ length: n + 1 }, (_, i) => {   // 볼 표면(조금 크게) 위 점
      const y = y0 + (y1 - y0) * i / n; return [Math.sqrt(Math.max(0, 2.02 ** 2 - (y - ballY) ** 2)), y];
    });
    const marker = (x, y, z, parent = after.cup) => {                // 이름표 위치용 빈 점
      const o = new THREE.Object3D(); o.position.set(x, y, z); parent.add(o); return o;
    };
    const R_IN = 3.0, R_OUT = 4.5, CUP_B = -20.6, CUP_T = -13.0;
    const cupMat = new THREE.MeshStandardMaterial({ color: 0xb9bec2, metalness: 0.5, roughness: 0.35, side: THREE.DoubleSide });
    M.steel.side = THREE.DoubleSide;
    after.cup.add(cutTube(R_IN, R_OUT, CUP_T - CUP_B - 0.6, cupMat, (CUP_T + CUP_B + 0.6) / 2)); // 컵 벽

    // 컵 바닥판: 냉각 구멍은 바닥에만
    const FLOOR_Y = CUP_B + 0.3;
    after.cup.add(cutCyl(R_OUT, 0.6, cupMat, FLOOR_Y));
    const coolMat = M.cooling.clone();
    coolMat.side = THREE.DoubleSide;
    FACES.forEach(th => {
      const f = faceOf(new THREE.PlaneGeometry(R_OUT, 0.6).translate(R_OUT / 2, 0, 0), cupMat, th);
      f.position.y = FLOOR_Y;
      [1.2, 2.3, 3.4].forEach(r => [0.012, -0.012].forEach(dz => {   // 잘린 면에 보이는 냉각 구멍 단면
        const hole = new THREE.Mesh(new THREE.CircleGeometry(0.17, 16), coolMat);
        hole.position.set(r, 0, dz); f.add(hole);
      }));
      after.cup.add(f);
    });
    [1.2, 2.3, 3.4].forEach(r => {                                   // 바닥 속 냉각 통로 (원형)
      const t = new THREE.Mesh(new THREE.TorusGeometry(r, 0.17, 8, 48, THL), coolMat);
      t.rotation.x = Math.PI / 2; t.rotation.z = Math.PI / 2 - TH0 - THL; // 잘린 구간 비움
      t.position.y = FLOOR_Y; after.cup.add(t);
    });
    after.coolingPlate = { material: coolMat };                      // applyPm 이 색을 바꾸는 공용 재질

    // 아래 구면 시트: 볼이 앉는 오목한 받침
    const SEAT_T = -18.23;
    after.cup.add(cutLathe([[0, CUP_B + 0.6], [R_IN - 0.02, CUP_B + 0.6], [R_IN - 0.02, SEAT_T], ...ballArc(SEAT_T, ballY - 2.02).filter(([r]) => r <= 1.6 + 1e-6).sort((a, b) => b[0] - a[0])], M.steel));

    // 합금 두 층: 아래층(시트 근처, T1) · 위층(저장부, T2)
    M.alloy.side = THREE.DoubleSide;
    const alloyLayer = (y0, y1) => {                                 // 볼을 감싸는 고리 모양 (볼과 겹치지 않음)
      const mat = M.alloy.clone();
      const r = R_IN - 0.03, rb = y => Math.sqrt(Math.max(0, 2.02 ** 2 - (y - ballY) ** 2));
      const g = cutLathe([[rb(y0), y0], [r, y0], [r, y1], ...ballArc(y1, y0, 10)], mat);
      g.material = mat;                                              // applyPm 이 층마다 색을 바꿈
      after.cup.add(g);
      return g;
    };
    after.alloyLow = alloyLayer(SEAT_T, -17.3);
    after.alloyUp  = alloyLayer(-17.3, -16.0);

    // 위 구면 링: 진공이 축을 미는 힘에도 볼이 뜨지 않게 위에서 잡음. 합금 주입 구멍 몇 개
    const RING_B = -16.0, RING_T = -14.8;
    after.upperRing = cutLathe([[R_IN - 0.02, RING_B], [R_IN - 0.02, RING_T], [1.35, RING_T], [1.33, -15.5], ...ballArc(-15.5, RING_B, 6).slice(1)], M.steel);
    after.cup.add(after.upperRing);
    const holeMat = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.9 });
    [-0.9, -0.3, 2.2, 2.8].forEach(a => {                            // 주입 구멍 (잘리지 않은 쪽에 보이게)
      const h = cyl(0.16, RING_T - RING_B + 0.02, holeMat, { y: (RING_T + RING_B) / 2, seg: 12 });
      h.position.x = 2.3 * Math.sin(CUT_DIR + Math.PI + a); h.position.z = 2.3 * Math.cos(CUT_DIR + Math.PI + a);
      after.cup.add(h);
    });

    // 2구역 히터 띠 H1(볼 높이) · H2(위 저장부 높이) + 바깥 단열 재킷
    after.coils = [[-18.0, 'H1'], [-16.5, 'H2']].map(([y]) => {
      const b = cutCyl(R_OUT + 0.12, 1.2, M.coil, y, true);
      after.cup.add(b);
      return b;
    });
    M.coil.side = THREE.DoubleSide;
    const jacketMat = new THREE.MeshStandardMaterial({ color: 0xd8d2c4, roughness: 1, side: THREE.DoubleSide });
    after.cup.add(cutTube(R_OUT + 0.3, R_OUT + 0.75, CUP_T - CUP_B - 0.6, jacketMat, (CUP_T + CUP_B + 0.6) / 2));

    // 온도 센서 T1(아래 시트 근처) · T2(저장부): 바깥에서 벽을 지나 합금까지
    const sensorAt = FACES[0] + 0.25;
    [[-18.0, 'T1'], [-16.5, 'T2']].forEach(([y]) => {
      const rod = cyl(0.12, 3.1, M.sensor, { seg: 10 });
      rod.rotation.z = Math.PI / 2; rod.rotation.y = sensorAt - Math.PI / 2;
      const rm = (R_IN - 0.4 + R_OUT + 1.3) / 2;
      rod.position.set(rm * Math.sin(sensorAt), y, rm * Math.cos(sensorAt));
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), M.sensor);
      head.position.set((R_OUT + 1.3) * Math.sin(sensorAt), y, (R_OUT + 1.3) * Math.cos(sensorAt));
      after.cup.add(rod, head);
    });

    // 뚜껑 + N₂, 스토퍼 링(축이 기울 수 있는 한계 ≈ ±2.5°, 치수 가정 · 그림은 과장)
    after.cup.add(cutTube(2.9, R_OUT + 0.75, 0.3, cupMat, CUP_T + 0.15));
    const n2 = cyl(0.2, 1.2, M.steel, { y: CUP_T + 0.9, seg: 12 });
    n2.position.set(-3.8 * Math.sin(CUT_DIR), 0, -3.8 * Math.cos(CUT_DIR)); n2.position.y = CUP_T + 0.9;
    after.cup.add(n2);
    after.stopper = torus(3.15, 0.25, M.dark, CUP_T + 0.55);
    after.cup.add(after.stopper);

    // 회전 방지 키의 고정 브래킷: 세로 홈(판 두 장 사이)에 키 핀이 들어감
    const brBase = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.3, 1.2), M.dark);
    brBase.position.set(5.3, CUP_T + 0.15, 0);
    after.cup.add(brBase);
    [-0.33, 0.33].forEach(z => {
      const pl = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.5, 0.12), M.dark);
      pl.position.set(5.3, CUP_T + 0.95, z); after.cup.add(pl);
    });

    // 볼 단면: 컵과 같은 120°를 잘라 냄 (잘린 면은 반원 판). 볼 안이 아니라 둘레의 합금이 보이게
    const ballMat = M.ball.clone();
    ballMat.side = THREE.DoubleSide;
    after.ball.geometry.dispose();
    after.ball.geometry = new THREE.SphereGeometry(2, 48, 32, TH0 + Math.PI / 2, THL);   // 구의 φ 기준은 원통보다 90° 앞
    after.ball.material = ballMat;
    FACES.forEach(th => after.ball.add(faceOf(new THREE.CircleGeometry(2, 32, -Math.PI / 2, Math.PI), ballMat, th)));

    after.marks = {
      ring: marker(R_IN * Math.sin(CUT_DIR - 0.9), RING_T, R_IN * Math.cos(CUT_DIR - 0.9)),
      key: marker(5.3, CUP_T + 1.7, 0),
      h1: marker((R_OUT + 0.2) * Math.sin(FACES[1] - 0.2), -18.0, (R_OUT + 0.2) * Math.cos(FACES[1] - 0.2)),
      h2: marker((R_OUT + 0.2) * Math.sin(FACES[1] - 0.2), -16.5, (R_OUT + 0.2) * Math.cos(FACES[1] - 0.2)),
      t1: marker((R_OUT + 1.3) * Math.sin(sensorAt), -18.0, (R_OUT + 1.3) * Math.cos(sensorAt)),
      t2: marker((R_OUT + 1.3) * Math.sin(sensorAt), -16.5, (R_OUT + 1.3) * Math.cos(sensorAt)),
      cool: marker(2.3 * Math.sin(CUT_DIR), FLOOR_Y - 0.2, 2.3 * Math.cos(CUT_DIR)),
      stop: marker(-3.15 * Math.sin(CUT_DIR + 0.6), CUP_T + 0.6, -3.15 * Math.cos(CUT_DIR + 0.6)),
      n2: marker(n2.position.x, CUP_T + 1.6, n2.position.z),
      jacket: marker((R_OUT + 0.75) * Math.sin(FACES[0] - 0.5), -14.2, (R_OUT + 0.75) * Math.cos(FACES[0] - 0.5)),
      dims: marker(-5.6, CUP_B + 0.4, 4.4),                        // 화면 왼쪽 아래
    };
    after.group.add(after.cup);

    after.liftPlate = cyl(15, 1, M.dark, { y: -21.1, seg: 64 });    // 승강 플레이트
    after.group.add(after.liftPlate);
    after.rails = []; after.carriages = [];
    [-1, 1].forEach(s => {                                           // 리니어 가이드: 고정 레일 + 움직이는 캐리지
      const rail = cyl(0.4, 14, M.steel, { y: -13.6, seg: 16 });
      rail.position.x = s * 13.5;
      const car = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.8, 1.6), M.dark);
      car.position.set(s * 13.5, -19.9, 0);
      car.castShadow = true;
      after.group.add(rail, car);
      after.rails.push(rail); after.carriages.push(car);
    });

    // 샤워헤드 측면 내장형 돌출 핀 ×3 (120°, 같은 길이): 구동부·하중 센서·LED 하우징 + 핀
    // 평소엔 샤워헤드 안에 수납(돌출 0), PM 때만 아래로 PIN_E 만큼 나옴
    after.PIN_R = 15.8;                                               // 핀 위치 반지름 (히터 Ø330 안쪽, 웨이퍼 Ø300 바깥)
    const TIP_R = 0.75;                                                // 핀 끝 구 반지름
    after.TIP_R = TIP_R;
    after.PIN_E = D.gap + 0.2 - TIP_R;                                // 최대 돌출 길이 (끝 아래면이 히터 공정 위치보다 0.2 아래)
    after.pins = [];
    [90, 330, 210].forEach(deg => {                                  // 핀1, 핀2, 핀3
      const [x, z] = polar(after.PIN_R, deg);
      const [hx, hz] = polar(D.showerR + 0.6, deg);
      const housing = new THREE.Mesh(new THREE.BoxGeometry(1.8, 2.4, 1.8), M.jig);  // 구동부 + 하중 센서
      housing.position.set(hx, showerBottom + 1.0, hz);
      housing.rotation.y = -deg * Math.PI / 180;
      const [lx, lz] = polar(D.showerR + 1.7, deg);
      const led = sphere(0.75, new THREE.MeshStandardMaterial({ color: 0x1f3a24, emissive: 0x000000 }));
      led.position.set(lx, showerBottom + 1.6, lz);
      const pocket = cyl(0.85, 0.08, M.jig, { y: showerBottom - 0.04, seg: 20 }); // 핀 수납부
      pocket.position.x = x; pocket.position.z = z;
      const rod = cyl(0.6, 1, M.pinAlign, { seg: 20 });              // 높이 1 → scale.y 로 길이 조절
      rod.position.set(x, 0, z);
      const tip = sphere(TIP_R, M.pinAlign);
      tip.position.set(x, 0, z);
      after.group.add(housing, led, pocket, rod, tip);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.14, 8, 32),
        new THREE.MeshStandardMaterial({ color: 0x3dff6e, emissive: 0x3dff6e, emissiveIntensity: 0.8 }));
      ring.rotation.x = Math.PI / 2;
      ring.position.set(x, 0, z);
      ring.visible = false;
      after.group.add(ring);                                         // 접촉 표시: 핀 끝이 히터 윗면에 닿은 자리
      after.pins.push({ x, z, rod, tip, led, ring });
    });
    after.contactY = showerBottom - after.PIN_E - TIP_R;             // 다 나온 핀 끝(구) 아래면 높이
    // 승강 플레이트와 함께 오르내리는 부품들 (히터 조립체 + 컵 + 스토퍼 + 가이드)
    after.liftParts = [asm, after.cup, after.liftPlate, ...after.carriages]
      .map(o => ({ o, y: o.position.y }));
  }
  scene.add(after.group);

  document.getElementById('stageLabel').textContent = 'MAF 장비';
  const exagNote = document.getElementById('exagNote');
  exagNote.hidden = false;
  exagNote.textContent = ' · 기울기 ×2 과장';

  /* ---------- AFTER: PM ①~⑧ 상태 ---------- */
  const PM = {
    exag: 2,             // 3D 기울기 시각 과장 배율
    tilt0: 1.4,          // PM 전 예시 기울기 (°, 가정)
    dir: 60,             // 기울어진 방향 (°, 예시) → 핀1 → 핀2 → 핀3 순서로 닿음
    meltC: 62,           // 녹는 온도 (변수 패널에서 합금 선택으로 바뀜)
    roomC: 25,
    k: 5,                // 핀 스프링 상수 N/mm (가정)
    fLimit: 5.0,         // 힘 제한 스프링 상한 N (가정): 더 눌려도 하중은 이 값에서 멈춤
    travel: 8,           // 핀 스프링 이동 거리 mm (6 mm 이상, 가정): 1.4° 기울기 높이 차 약 7 mm를 흡수
    dFLimit: 0.10,       // 하중 차이 기준: 평균의 10 % 이내 (가정)
    preload: 0.2,        // ⑤에서 세 핀 접촉 후 더 올리는 양 (3D 단위)
    over: 0.05,          // ①에서 마지막 핀이 막 닿을 만큼만 더 올리는 양 (3D 단위)
    tilt1: 0.40,         // 볼트 1차 조정 후 남은 기울기 (°, 가정) → ③부터 사용
    touch: 0.05,         // ⑤ 회전 중 핀1을 살짝 누른 채 유지 (LED 켜짐)
    target: 0, cur: 0,
  };
  const targetC = () => PM.meltC + 10;                               // 가열 목표 (가정: 녹는 온도 + 10 °C)
  const clamp01 = x => Math.min(1, Math.max(0, x));
  const seg = (p, a, b) => clamp01((p - a) / (b - a));
  const ease = x => x * x * (3 - 2 * x);
  const lerp = (a, b, k) => a + (b - a) * k;
  const RAD = Math.PI / 180;
  const pivotToTop = D.heaterTop - after.assembly.userData.pivotY;  // 볼 중심 → 히터 윗면

  // 승강 lift, 기울기 (fx: x축 기준, fz: z축 기준, 시각값 rad) 일 때 핀 i 아래 히터 윗면 높이
  function topAtPin(i, lift, fx, fz) {
    const pin = after.pins[i], phi = Math.hypot(fx, fz);
    return lift + D.heaterTop - pivotToTop * (1 - Math.cos(phi)) + pin.z * Math.sin(fx) + pin.x * Math.sin(fz);
  }
  // 핀 i가 막 닿는 승강 높이
  const liftForPin = (i, fx, fz) => after.contactY - topAtPin(i, 0, fx, fz);
  const tiltVec = (s, deg = PM.tilt0) => {                           // s: 1 = 주어진 기울기, 0 = 평행
    const phi = deg * PM.exag * RAD * s;
    return [phi * Math.sin(PM.dir * RAD), phi * Math.cos(PM.dir * RAD)];
  };

  // PM 6단계: t = 0(① 시작) ~ 6(⑥ 끝)
  function pmState(t) {
    const [fx0, fz0] = tiltVec(1);
    const st = { step: Math.min(6, Math.floor(t) + 1), ext: after.PIN_E, lift: 0, f: [fx0, fz0],
                 T1: PM.roomC, T2: PM.roomC, cool: 0, coil: 0, measured: false, retracted: false };
    const k = Math.floor(Math.min(t, 5.999)), p = t - k;
    const L0 = -1.9;                                                 // 핀 돌출 · ③ 시작 높이 (핀과 확실히 떨어짐)
    const Lall = Math.max(...[0, 1, 2].map(i => liftForPin(i, fx0, fz0)));   // 마지막 핀까지 닿는 높이
    const f1 = tiltVec(1, PM.tilt1);                                 // 볼트 1차 조정 후 기울기
    const L1 = liftForPin(0, ...f1);                                 // 첫 핀만 닿는 높이
    const Llevel = liftForPin(0, 0, 0);
    const Th = targetC();
    switch (k) {
      case 0: // ① 측정: 히터를 내리고 핀 3개 돌출 → 천천히 올려 닿는 위치 기록
        st.lift = p < 0.45 ? lerp(0, L0, ease(seg(p, 0, 0.2))) : lerp(L0, Lall + PM.over, seg(p, 0.45, 0.92));
        st.ext = after.PIN_E * ease(seg(p, 0.2, 0.4));
        st.measured = p >= 0.92;
        break;
      case 1: { // ② 판단: 측정 끝 → 히터를 내려 핀에서 뗌 → (1° 초과면) 볼트 1차 조정 1.40° → 0.40°
        st.lift = lerp(Lall + PM.over, L0, ease(seg(p, 0.35, 0.65)));
        st.measured = true;
        const a = PM.tilt0 > 1 ? ease(seg(p, 0.7, 0.95)) : 0;
        st.f = tiltVec(1, lerp(PM.tilt0, PM.tilt1, a));
        break;
      }
      case 2: // ③ 첫 접촉: 굳은 채 기운 상태(0.40°) → 핀1만 살짝 닿음 (LED 1개)
        st.f = f1;
        st.lift = lerp(L0, L1 + PM.touch, ease(seg(p, 0, 0.7)));
        break;
      case 3: { // ④ 녹임 · 정렬: H1·H2 ON → 녹으면 계속 올림 → 핀 3개 접촉 · 하중 고름
        st.coil = 1;
        st.T1 = lerp(PM.roomC, Th, seg(p, 0.0, 0.35));
        st.T2 = lerp(PM.roomC, Th, seg(p, 0.05, 0.4));
        if (p < 0.42) { st.f = f1; st.lift = L1 + PM.touch; }         // 녹을 때까지 첫 접촉 유지
        else if (p < 0.8) { st.f = tiltVec(1 - ease(seg(p, 0.42, 0.8)), PM.tilt1); st.lift = liftForPin(0, ...st.f) + PM.touch; }
        else { st.f = [0, 0]; st.lift = Llevel + lerp(PM.touch, PM.preload, ease(seg(p, 0.8, 0.92))); }
        break;
      }
      case 4: // ⑤ 굳힘: 핀에 닿은 채 바닥 냉각 → 아래(T1)부터 위(T2)로
        st.f = [0, 0]; st.lift = Llevel + PM.preload;
        st.cool = 1 - seg(p, 0.92, 1);
        st.T1 = lerp(Th, PM.roomC, seg(p, 0.05, 0.6));
        st.T2 = lerp(Th, PM.roomC, seg(p, 0.3, 0.9));
        break;
      case 5: // ⑥ 재측정 · 복귀: 식힌 뒤 측정 → 핀 수납 → 공정 위치
        st.f = [0, 0];
        st.measured = true;
        st.lift = lerp(Llevel + PM.preload, 0, ease(seg(p, 0.5, 1)));
        st.ext = after.PIN_E * (1 - ease(seg(p, 0.35, 0.65)));
        st.retracted = p >= 0.65;
        break;
    }
    if (t >= 6) { st.ext = 0; st.lift = 0; st.f = [0, 0]; st.retracted = true; }
    st.temp = Math.max(st.T1, st.T2);

    // 핀별 접촉 · 눌린 거리 · 하중
    st.pins = after.pins.map((pin, i) => {
      const top = topAtPin(i, st.lift, ...st.f);
      const room = showerBottom - after.TIP_R - top;                 // 핀이 나올 수 있는 길이
      const ext = Math.max(0, Math.min(st.ext, room));
      const full = st.ext > after.PIN_E - 1e-3;
      const xVis = full ? Math.max(0, st.ext - ext) : 0;             // 눌린 거리 (3D 단위)
      const xmm = xVis * 10 / PM.exag;                               // 실제 mm (과장 보정)
      const F = Math.min(PM.k * xmm, PM.fLimit);                     // 힘 제한 스프링: 상한에서 멈춤
      return { ext, on: F > 0.05, xmm, F };                           // LED = 접촉 = 하중 발생
    });
    return st;
  }

  const C_SOLID = new THREE.Color(0x8e9399), C_MELT = new THREE.Color(0xff7a1a), C_FREEZE = new THREE.Color(0x7fd3ff);
  const C_COIL_OFF = new THREE.Color(0x6f757a), C_COIL_ON = new THREE.Color(0xc0392b);
  const C_COOL_OFF = new THREE.Color(0x56656f), C_COOL_ON = new THREE.Color(0x4fc3ff);
  const LED_OFF = new THREE.Color(0x1f3a24), LED_ON = new THREE.Color(0x3dff6e);
  function applyPm(st) {
    after.liftParts.forEach(({ o, y }) => { o.position.y = y + st.lift; });
    after.assembly.rotation.set(-st.f[0], 0, st.f[1]);
    after.pins.forEach((pin, i) => {
      const e = st.pins[i].ext;
      pin.rod.scale.y = Math.max(e, 0.001);
      pin.rod.position.y = showerBottom - e / 2;
      pin.tip.position.y = showerBottom - e;
      pin.rod.visible = e > 0.02;
      pin.tip.visible = e > 0.02;
      const on = st.pins[i].on;
      pin.led.material.color.copy(on ? LED_ON : LED_OFF);
      pin.led.material.emissive.copy(on ? LED_ON : LED_OFF).multiplyScalar(on ? 0.9 : 0);
      pin.ring.visible = on;
      pin.ring.position.y = showerBottom - e - after.TIP_R + 0.03;    // = 히터 윗면 (핀 끝 아래면)
    });
    [[after.alloyLow, st.T1], [after.alloyUp, st.T2]].forEach(([m, T]) => {
      const liq = clamp01((T - (PM.meltC - 2)) / 4);                 // 녹는점 근처에서 주황
      const freeze = st.cool > 0 && T < PM.meltC ? clamp01(1 - (PM.meltC - T) / 15) : 0; // 막 굳은 부분 = 하늘색
      m.material.color.copy(C_SOLID).lerp(C_FREEZE, freeze).lerp(C_MELT, liq);
      m.material.emissive.setHex(0xff5a00).multiplyScalar(liq * 0.45);
    });
    M.coil.color.copy(C_COIL_OFF).lerp(C_COIL_ON, st.coil);           // 꺼짐 = 회색, 켜짐 = 빨강
    M.coil.emissive.setHex(0xff3a1a).multiplyScalar(st.coil * 0.9);
    after.coolingPlate.material.color.copy(C_COOL_OFF).lerp(C_COOL_ON, st.cool); // 꺼짐 = 청회색, 켜짐 = 파랑
    after.coolingPlate.material.emissive.setHex(0x29b6ff).multiplyScalar(st.cool * 1.1);
  }

  const loadEls = [...document.querySelectorAll('#hudLoads .load')];
  const ilEls = {};
  document.querySelectorAll('[data-il]').forEach(el => { ilEls[el.dataset.il] = el; });
  let ilCache = '';
  function updateInterlock(st, on) {
    const lim = PM.meltC - 20;                                       // 공정 시작 상한 (가정)
    const c = {
      t1m: st.T1 >= PM.meltC, t2m: st.T2 >= PM.meltC, load3: on === 3,
      t1l: st.T1 <= lim, t2l: st.T2 <= lim, ret: st.retracted,
    };
    const key = JSON.stringify(c) + lim;
    if (key === ilCache) return;
    ilCache = key;
    Object.entries(c).forEach(([k, v]) => ilEls[k] && ilEls[k].classList.toggle('ok', v));
    document.getElementById('ilAlign').classList.toggle('ok', c.t1m && c.t2m && c.load3);
    document.getElementById('ilStart').classList.toggle('ok', c.t1l && c.t2l && c.ret);
    document.querySelectorAll('.il-lim').forEach(el => { el.textContent = lim; });
  }
  let hudCache = '';
  function updateHud(st) {
    const real = Math.hypot(...st.f) / PM.exag / RAD;               // 실제 기울기 (°)
    const level = real < 0.005;
    const measuring = st.step === 1 && !st.measured;
    let tilt;
    if (measuring) tilt = '측정 중…';
    else if (level) tilt = '<span class="good">≈ 0° (이론)</span>';
    else tilt = `<span class="${real > 1 ? 'bad' : 'good'}">${real.toFixed(2)}°</span>`;
    const gap = measuring ? '—' : (330 * Math.tan(real * RAD)).toFixed(1) + ' mm';
    const liq1 = st.T1 >= PM.meltC, liq2 = st.T2 >= PM.meltC;
    const alloy = `<span class="${liq1 || liq2 ? 'hot' : ''}">T1 ${Math.round(st.T1)} · T2 ${Math.round(st.T2)} °C</span>`;

    const F = st.pins.map(p => p.F), on = st.pins.filter(p => p.on).length;
    const fMax = Math.max(...F), fMin = Math.min(...F), fAvg = (F[0] + F[1] + F[2]) / 3;
    const even = on === 3 && fAvg > 0 && (fMax - fMin) <= PM.dFLimit * fAvg;
    const dF = on === 3 ? `<span class="${even ? 'good' : 'bad'}">${(fMax - fMin).toFixed(1)} N ${even ? '고름' : '차이 큼'}</span>` : '—';
    const within = PM.tilt0 <= 1;

    let msg = '';
    switch (st.step) {
      case 1: msg = st.measured ? '닿은 순서 핀1 → 핀2 → 핀3 · 닿은 높이 z 3개로 기울기 계산' : '진공 상태 · 핀 3개 돌출 → 히터를 천천히 올림'; break;
      case 2: msg = within ? `${PM.tilt0}° ≤ 1° → 끝. 바로 ⑥` : `${PM.tilt0}° > 1° → 볼트 조정 ${PM.tilt0.toFixed(2)}° → ${PM.tilt1.toFixed(2)}° (가정) → ③`; break;
      case 3: msg = `볼트 조정 후 남은 ${PM.tilt1.toFixed(2)}° (가정) · 굳은 채 → 첫 핀 1개만 닿음 (작은 하중)`; break;
      case 4: msg = on < 3 ? `H1·H2 ON · 녹는점 약 ${PM.meltC} °C → 녹으면 계속 올림` : '핀 3개 접촉 · 하중 고름 = 평행 (기준: 평균의 10 % 이내, 가정)'; break;
      case 5: msg = '핀에 닿은 채 바닥 냉각 → 아래(T1)부터 위(T2)로 굳음'; break;
      case 6: msg = st.retracted ? '핀 수납 (0 N) → 공정 복귀' : '식힌 뒤 재측정 · 하중이 고르면 평행'; break;
    }
    updateInterlock(st, on);
    let z = ['', '', ''];
    if (st.step <= 2) {
      const f0 = tiltVec(1), Ls = [0, 1, 2].map(i => liftForPin(i, ...f0)), L0 = Math.min(...Ls);
      z = Ls.map((L, i) => (st.measured || st.pins[i].on) ? `z ${((L - L0) * 10 / PM.exag).toFixed(2)} mm` : 'z —');
    }
    const key = [st.step, tilt, gap, alloy, dF, msg, ...z, ...F.map(f => f.toFixed(1)), ...st.pins.map(p => +p.on)].join('|');
    if (key === hudCache) return;
    hudCache = key;
    $('hudTilt').innerHTML = tilt;
    $('hudGap').textContent = gap;
    $('hudAlloy').innerHTML = alloy;
    $('hudDF').innerHTML = dF;
    const sp = $('hudSpring');
    sp.hidden = !(fMax >= PM.fLimit - 0.05);                         // 상한에 걸린 핀이 있을 때
    sp.textContent = `${PM.fLimit.toFixed(1)} N = 힘 제한 스프링 상한 · 이동 거리 ${PM.travel} mm (≥ 6 mm) · 가정`;
    $('hudMsg').textContent = msg;
    const scale = PM.fLimit;                                         // 막대 눈금: 힘 제한 상한 = 꽉 참
    loadEls.forEach((el, i) => {
      el.classList.toggle('on', st.pins[i].on);
      el.querySelector('u').style.width = (F[i] / scale * 100) + '%';
      el.querySelector('em').textContent = F[i].toFixed(1) + ' N';
      el.querySelector('s').textContent = z[i];
    });
  }

  const mobileMq = window.matchMedia('(max-width: 820px)');
  // 카메라 프리셋: 핀 3개 근접 / 볼·합금 컵 확대 / 전체
  const CAMS = {
    full: { pos: new THREE.Vector3(56, 16, 64), tgt: new THREE.Vector3(0, -6, 0) },
    pins: { pos: new THREE.Vector3(43, 2.6, 54), tgt: new THREE.Vector3(0, 0.8, -1) },   // Gap 높이에서 비스듬히: 핀 3개가 한 화면에
    pinsWide: { pos: new THREE.Vector3(60, 10, 77), tgt: new THREE.Vector3(0, -0.5, -1) }, // 핀 3개 + 히터 가장자리 + 양쪽 LED
    cup:  { pos: new THREE.Vector3(17.5, -11, 22), tgt: new THREE.Vector3(0.6, -16.9, 0) }, // 단면 쪽에서: 볼·합금이 보이게
  };
  const STEP_CAM = { 1: 'pins', 2: 'full', 3: 'pins', 4: 'cup', 5: 'cup', 6: 'pinsWide' };
  const camFor = (step, p) => step === 4 && p >= 0.42 ? 'pinsWide' : step === 6 && p >= 0.6 ? 'full' : STEP_CAM[step];
  const camMove = { key: 'full', t: 1, fromPos: new THREE.Vector3(), fromTgt: new THREE.Vector3() };
  function setCam(key) {
    if (key === camMove.key) return;
    camMove.key = key; camMove.t = 0;
    camMove.fromPos.copy(camera.position); camMove.fromTgt.copy(controls.target);
  }
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  // 이동 없이 바로 목표 상태로 (동작 줄이기 설정 사용자, 화면 확인용)
  function snap() {
    PM.cur = PM.target;
    camMove.t = 1;
    camera.position.copy(CAMS[camMove.key].pos);
    controls.target.copy(CAMS[camMove.key].tgt);
  }
  function stepCam() {                                               // 렌더 루프에서 호출: 약 1.2초 동안 부드럽게 이동
    if (reduceMotion.matches && camMove.t < 1) { camMove.t = 0.999; }
    if (camMove.t >= 1) return;
    camMove.t = Math.min(1, camMove.t + 1 / 72);
    const k = ease(camMove.t), c = CAMS[camMove.key];
    camera.position.lerpVectors(camMove.fromPos, c.pos, k);
    controls.target.lerpVectors(camMove.fromTgt, c.tgt, k);
  }

  function jumpCam(key) {                                            // 처음엔 이동 없이 바로
    camMove.key = key; camMove.t = 1;
    camera.position.copy(CAMS[key].pos); controls.target.copy(CAMS[key].tgt);
  }
  let stageVisible = true;                                           // 3D 칸이 화면에 보일 때만 렌더

  /* ---------- 한 화면 한 단계: 들어오면 그 단계 애니메이션을 한 번 재생하고 끝 상태에서 멈춤 ---------- */
  const DUR = [0, 6, 4.5, 3, 6.5, 5, 4.5];                           // 단계별 재생 시간 (초)
  const stepEls = [...document.querySelectorAll('.steps [data-step]')];
  const cellEls = [...document.querySelectorAll('.progress [data-go]')];
  const deck = { step: 1, t0: 0 };
  const interlockEl = document.querySelector('.interlock');
  const skipping = () => PM.tilt0 <= 1;                             // ② 기준 안 → ③~⑤ 건너뜀
  function go(n, p = 0) {
    n = Math.min(6, Math.max(1, n));
    const first = deck.t0 === 0;
    deck.step = n;
    deck.t0 = performance.now() - p * DUR[n] * 1000;
    stepEls.forEach(li => li.classList.toggle('active', +li.dataset.step === n));
    cellEls.forEach(b => { const on = +b.dataset.go === n; b.classList.toggle('on', on); b.setAttribute('aria-current', on ? 'step' : 'false'); });
    interlockEl.hidden = n !== 6;                                     // 인터록 4칸은 ⑥에서만
    $('prevBtn').disabled = n === 1;
    $('nextBtn').disabled = n === 6;
    playDeck();
    PM.cur = PM.target;                                              // 단계를 바꾸면 그 단계 시작 상태로 바로
    first ? jumpCam(camFor(n, p)) : setCam(camFor(n, p));
  }
  function playDeck() {                                              // 렌더 루프에서 호출
    const n = deck.step;
    const p = reduceMotion.matches ? 1 : Math.min(1, (performance.now() - deck.t0) / (DUR[n] * 1000));
    PM.target = n - 1 + p * (n === 6 ? 1 : 0.999);
    setCam(camFor(n, p));
  }
  const next = () => go(deck.step === 2 && skipping() ? 6 : deck.step + 1);
  const prev = () => go(deck.step === 6 && skipping() ? 2 : deck.step - 1);
  $('nextBtn').addEventListener('click', next);
  $('prevBtn').addEventListener('click', prev);
  cellEls.forEach(b => b.addEventListener('click', () => go(+b.dataset.go)));   // 지금 단계를 누르면 다시 재생
  window.addEventListener('keydown', e => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); next(); }
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); prev(); }
  });
  let wheelLock = 0;                                                 // 데스크톱: 휠 한 번 = 한 단계
  window.addEventListener('wheel', e => {
    if (mobileMq.matches || e.target.closest('.info') || Math.abs(e.deltaY) < 20) return;
    const now = performance.now();
    if (now < wheelLock) return;
    wheelLock = now + 900;
    e.deltaY > 0 ? next() : prev();
  }, { passive: true });

  /* ---------- 3D 부품 라벨 ---------- */
  const LABELS = [
    { text: '리니어 가이드', obj: () => after.rails[1], dy: 4 },
    { text: '승강 플레이트', obj: () => after.liftPlate, dx: -10, dy: 0 },
    { text: '내장 돌출 핀', obj: () => after.pins[0].tip, dy: 0, show: () => after.pins[0].tip.visible },
    { text: '볼 · 합금 컵', obj: () => after.cup, dx: 4.5, dy: -18 },
    ...[['위 구면 링 (주입 구멍)', 'ring'], ['회전 방지 키', 'key'], ['H1', 'h1'], ['H2', 'h2'], ['T1', 't1'], ['T2', 't2'],
        ['냉각 구멍 (바닥만)', 'cool'], ['스토퍼 링 ±2.5° (가정)', 'stop'], ['뚜껑 + N₂', 'n2'], ['단열 재킷', 'jacket'],
        ['가정: 볼 Ø40 · 볼 공간 Ø60 · 컵 Ø90×76 mm', 'dims']]
      .map(([text, k]) => ({ text, obj: () => after.marks[k], cup: true })),
  ];
  const labelLayer = document.createElement('div');
  labelLayer.className = 'labels';
  stage.appendChild(labelLayer);
  LABELS.forEach(l => { l.el = document.createElement('span'); l.el.textContent = l.text; labelLayer.appendChild(l.el); });
  const tmpV = new THREE.Vector3();
  function updateLabels() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    LABELS.forEach(l => {
      const o = l.obj();
      let ok = (!l.show || l.show()) && !!l.cup === (camMove.key === 'cup');
      if (ok) {
        o.getWorldPosition(tmpV);
        tmpV.x += l.dx || 0; tmpV.y += l.dy || 0;
        if (l.dy !== undefined && o === after.cup) tmpV.y = l.dy + o.position.y;   // 컵 그룹 원점은 0이라 높이 직접 지정
        tmpV.project(camera);
        ok = tmpV.z < 1 && Math.abs(tmpV.x) < 1.05 && Math.abs(tmpV.y) < 1.05;
      }
      l.ok = ok;
      if (ok) { l.px = (tmpV.x + 1) / 2 * w + 8; l.py = (1 - tmpV.y) / 2 * h - 10; }
    });
    // 겹침 검사: 앞의 라벨과 겹치면 숨김
    const boxes = [];
    LABELS.forEach(l => {
      if (l.ok) {
        if (!l.w) { l.el.hidden = false; l.w = l.el.offsetWidth; l.h = l.el.offsetHeight; }
        const b = [l.px, l.py, l.w || 80, l.h || 16];
        if (boxes.some(o => b[0] < o[0] + o[2] && o[0] < b[0] + b[2] && b[1] < o[1] + o[3] && o[1] < b[1] + b[3])) l.ok = false;
        else boxes.push(b);
      }
      l.el.hidden = !l.ok;
      if (l.ok) l.el.style.transform = `translate(${l.px - 8}px, ${l.py + 10}px)`;
    });
  }

  /* ---------- 크기 · 렌더 루프 ---------- */
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  new IntersectionObserver(es => { stageVisible = es[0].isIntersecting; }).observe(canvas);
  renderer.setAnimationLoop(() => {
    if (!stageVisible) return;
    playDeck();
    PM.cur = PM.target;
    const st = pmState(PM.cur);
    applyPm(st);
    updateHud(st);
    stepCam();
    controls.update();
    updateLabels();
    renderer.render(scene, camera);
  });

  /* ---------- ② 판단 분기: 1° 안이면 ⑥으로 ---------- */
  const branchEl = document.getElementById('branch');
  function setTilt0(v) {
    PM.tilt0 = v;
    const yes = v <= 1;
    branchEl.classList.toggle('yes', yes);
    branchEl.classList.toggle('no', !yes);
    $('brTilt').textContent = v.toFixed(2) + '°';
    branchEl.querySelectorAll('[data-tilt]').forEach(b => b.classList.toggle('on', +b.dataset.tilt === v));
    cellEls.forEach(b => b.classList.toggle('skipped', yes && [3, 4, 5].includes(+b.dataset.go)));
    hudCache = '';
  }
  branchEl.querySelectorAll('[data-tilt]').forEach(b => b.addEventListener('click', () => setTilt0(+b.dataset.tilt)));
  branchEl.querySelector('[data-goto]').addEventListener('click', e => {
    e.preventDefault();
    go(6);
  });
  setTilt0(PM.tilt0);
  go(1);

  // 콘솔 확인용 참조
  window.MAF = { THREE, scene, camera, controls, D, M, after, PM, pmState, snap, go, setTilt0 };
})();
