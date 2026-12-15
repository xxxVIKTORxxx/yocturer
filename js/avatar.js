import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CONFIG } from './config.js';

export class AvatarController {
  constructor(containerId, loaderId) {
    this.container = document.getElementById(containerId);
    this.loaderEl = document.getElementById(loaderId);

    this.scene = null;
    this.camera = null;
    this.renderer = null;
    this.avatar = null;

    // Ссылки на меши с морфами лица и кости (Mixamo / MetaPerson)
    this.morphMeshes = [];
    this.headBone = null;
    this.neckBone = null;
    this.spineBone = null;

    // Состояния анимации
    this.clock = new THREE.Clock();
    this.isSpeaking = false;
    this.isListening = false;
    this.mouthTarget = 0;
    this.mouthCurrent = 0;

    // Таймеры для моргания
    this.blinkTimer = 0;
    this.nextBlinkTime = 3;
    this.blinkValue = 0;
  }

  async init() {
    const width = this.container.clientWidth || 800;
    const height = this.container.clientHeight || 600;

    // 1. Сцена
    this.scene = new THREE.Scene();

    // 2. Камера (портретный ракурс как в Zoom)
    this.camera = new THREE.PerspectiveCamera(32, width / height, 0.1, 100);
    this.camera.position.set(0, 1.55, 1.15);
    this.camera.lookAt(0, 1.52, 0);

    // 3. Рендерер
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.container.appendChild(this.renderer.domElement);

    // 4. Студийный свет (трехточечный)
    const hemiLight = new THREE.HemisphereLight(0xffffff, 0x2b303a, 1.1);
    hemiLight.position.set(0, 3, 0);
    this.scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff5e8, 1.6);
    keyLight.position.set(1.2, 2.2, 2.0);
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x4da6ff, 0.9);
    rimLight.position.set(-1.5, 1.8, -1.5);
    this.scene.add(rimLight);

    // 5. Загрузка модели teacher.glb
    await this.loadModel(CONFIG.AVATAR_PATH);

    // 6. Адаптация при изменении размера окна
    window.addEventListener('resize', () => this.onResize());

    // 7. Запуск цикла рендера
    this.animate();
  }

    loadModel(url) {
    return new Promise((resolve) => {
      const loader = new GLTFLoader();
      loader.load(
        url,
        (gltf) => {
          this.avatar = gltf.scene;
          this.scene.add(this.avatar);

          this.leftArm = null;
          this.rightArm = null;

          // Обходим модель: ищем морфы лица и кости скелета
          this.avatar.traverse((node) => {
            if (node.isMesh && node.morphTargetDictionary && node.morphTargetInfluences) {
              this.morphMeshes.push(node);
            }
            if (node.isBone) {
              const name = node.name.toLowerCase();
              if (name.includes('head') && !name.includes('top') && !name.includes('end')) {
                this.headBone = node;
              } else if (name.includes('neck')) {
                this.neckBone = node;
              } else if (name.includes('spine1') || name.includes('spine2') || name === 'spine') {
                this.spineBone = node;
              } else if (name.includes('leftarm') && !name.includes('fore')) {
                this.leftArm = node;
              } else if (name.includes('rightarm') && !name.includes('fore')) {
                this.rightArm = node;
              }
            }
          });

          // Опускаем руки из T-позы вдоль тела
          if (this.leftArm) this.leftArm.rotation.z = 1.2;
          if (this.rightArm) this.rightArm.rotation.z = -1.2;

          // Автоцентровка камеры по реальной высоте загруженного аватара
          this.frameHeadAndShoulders();

          if (this.loaderEl) this.loaderEl.classList.add('hidden');
          resolve();
        },
        undefined,
        (error) => {
          console.error('Ошибка загрузки 3D-модели:', error);
          if (this.loaderEl) {
            this.loaderEl.textContent =
              'Не удалось загрузить assets/teacher.glb. Проверьте путь к файлу и запуск через Live Server.';
          }
          resolve();
        }
      );
    });
  }


  frameHeadAndShoulders() {
    if (!this.avatar) return;
    const box = new THREE.Box3().setFromObject(this.avatar);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());

    // Ставим камеру на уровень глаз/груди (примерно 86% от полной высоты модели)
    const eyeLevelY = box.min.y + size.y * 0.86;
    const distance = Math.max(size.y * 0.62, 0.85);

    this.camera.position.set(center.x, eyeLevelY, center.z + distance);
    this.camera.lookAt(center.x, eyeLevelY - size.y * 0.03, center.z);
  }

  setSpeaking(active) {
    this.isSpeaking = active;
    if (!active) {
      this.mouthTarget = 0;
    }
  }

  setListening(active) {
    this.isListening = active;
  }

  // Вызывается на каждом произнесенном слове из speech.js
  pulseMouth() {
    if (!this.isSpeaking) return;
    this.mouthTarget = 0.45 + Math.random() * 0.4;
    setTimeout(() => {
      if (this.isSpeaking) {
        this.mouthTarget = 0.12 + Math.random() * 0.15;
      }
    }, 110);
  }

  setMorphValue(morphName, value) {
    for (const mesh of this.morphMeshes) {
      const idx = mesh.morphTargetDictionary[morphName];
      if (idx !== undefined) {
        mesh.morphTargetInfluences[idx] = value;
      }
    }
  }

  updateAnimations(elapsed, delta) {
    if (!this.avatar) return;

    // 1. Легкое дыхание и покачивание тела
    const breath = Math.sin(elapsed * 1.8) * 0.015;
    if (this.spineBone) {
      this.spineBone.rotation.x = breath;
    }

    // 2. Движения головы (кивки при речи или наклон при слушании ученика)
    if (this.headBone) {
      if (this.isListening) {
        // Внимательный наклон головы, когда ученик поднял руку и говорит
        this.headBone.rotation.z = THREE.MathUtils.lerp(this.headBone.rotation.z, 0.08, 0.08);
        this.headBone.rotation.x = THREE.MathUtils.lerp(this.headBone.rotation.x, 0.05, 0.08);
      } else if (this.isSpeaking) {
        // Живые легкие кивки во время объяснения
        const nodX = Math.sin(elapsed * 4.5) * 0.035;
        const turnY = Math.sin(elapsed * 2.1) * 0.04;
        this.headBone.rotation.x = THREE.MathUtils.lerp(this.headBone.rotation.x, nodX, 0.1);
        this.headBone.rotation.y = THREE.MathUtils.lerp(this.headBone.rotation.y, turnY, 0.1);
        this.headBone.rotation.z = THREE.MathUtils.lerp(this.headBone.rotation.z, 0, 0.1);
      } else {
        // Спокойное ожидание
        this.headBone.rotation.x = THREE.MathUtils.lerp(this.headBone.rotation.x, Math.sin(elapsed * 0.9) * 0.015, 0.05);
        this.headBone.rotation.y = THREE.MathUtils.lerp(this.headBone.rotation.y, Math.cos(elapsed * 0.7) * 0.025, 0.05);
        this.headBone.rotation.z = THREE.MathUtils.lerp(this.headBone.rotation.z, 0, 0.05);
      }
    }

    // 3. Моргание глазами
    this.blinkTimer += delta;
    if (this.blinkTimer >= this.nextBlinkTime) {
      this.blinkValue = 1;
      if (this.blinkTimer >= this.nextBlinkTime + 0.14) {
        this.blinkValue = 0;
        this.blinkTimer = 0;
        this.nextBlinkTime = 2.5 + Math.random() * 3.5;
      }
    }
    this.setMorphValue('eyeBlinkLeft', this.blinkValue);
    this.setMorphValue('eyeBlinkRight', this.blinkValue);

    // 4. Плавный липсинк (открытие челюсти/рта)
    if (this.isSpeaking && this.mouthTarget < 0.1) {
      // Фоновая артикуляция, если браузер редко шлет события onboundary
      this.mouthTarget = (Math.sin(elapsed * 16) * 0.5 + 0.5) * 0.45;
    }
    this.mouthCurrent = THREE.MathUtils.lerp(this.mouthCurrent, this.mouthTarget, 0.35);
    this.setMorphValue('jawOpen', this.mouthCurrent);
    this.setMorphValue('mouthOpen', this.mouthCurrent * 0.8);
  }

  animate() {
    requestAnimationFrame(() => this.animate());
    const delta = this.clock.getDelta();
    const elapsed = this.clock.getElapsedTime();

    this.updateAnimations(elapsed, delta);
    if (this.renderer && this.scene && this.camera) {
      this.renderer.render(this.scene, this.camera);
    }
  }

  onResize() {
    if (!this.container || !this.renderer || !this.camera) return;
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }
}

