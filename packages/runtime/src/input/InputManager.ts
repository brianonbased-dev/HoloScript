import * as THREE from 'three';

export interface InputEvent {
  type: 'hover' | 'leave' | 'select_start' | 'select_end' | 'grab_start' | 'grab_end';
  object: THREE.Object3D;
  source: 'mouse' | 'hand_left' | 'hand_right';
  point?: THREE.Vector3;
}

/** A press that moves further than this, in pixels, is a drag and no click. */
const MAX_CLICK_MOVE = 6;

export class InputManager {
  private raycaster = new THREE.Raycaster();
  private mouse = new THREE.Vector2();
  private hoveredObject: THREE.Object3D | null = null;
  private heldObject: THREE.Object3D | null = null;
  private isMouseDown = false;
  private press: { x: number; y: number; thing?: THREE.Object3D } | null = null;

  // VR Controllers
  private controllers: THREE.XRTargetRaySpace[] = [];

  constructor(
    private scene: THREE.Scene,
    private camera: THREE.Camera,
    private canvas: HTMLElement,
    /** Told of a click or a tap on a thing: pressed and let go on it, without a drag. */
    private onClick?: (object: THREE.Object3D, point: THREE.Vector3) => void
  ) {
    this.setupMouse();
    this.canvas.addEventListener('pointerdown', this.pressed);
    this.canvas.addEventListener('pointerup', this.released);
    this.canvas.addEventListener('pointercancel', this.forgotten);
  }

  /** Stops telling of clicks. */
  dispose() {
    this.canvas.removeEventListener('pointerdown', this.pressed);
    this.canvas.removeEventListener('pointerup', this.released);
    this.canvas.removeEventListener('pointercancel', this.forgotten);
  }

  private readonly pressed = (e: PointerEvent) => {
    // A second finger makes it a pinch, not a tap.
    if (!e.isPrimary) this.press = null;
    else if (e.button === 0) {
      this.press = { x: e.clientX, y: e.clientY, thing: this.thingAt(e)?.thing };
    }
  };

  private readonly forgotten = () => {
    this.press = null;
  };

  private readonly released = (e: PointerEvent) => {
    const { press } = this;
    if (!e.isPrimary || e.button !== 0) return;
    this.press = null;
    if (!press || Math.hypot(e.clientX - press.x, e.clientY - press.y) > MAX_CLICK_MOVE) return;
    const at = this.thingAt(e);
    if (at && at.thing === press.thing) this.onClick?.(at.thing, at.point);
  };

  /** The nearest thing of the scene that can be seen under the pointer. */
  private thingAt(e: PointerEvent): { thing: THREE.Object3D; point: THREE.Vector3 } | undefined {
    const rect = this.canvas.getBoundingClientRect();
    const at = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1
    );
    this.camera.updateMatrixWorld();
    this.scene.updateMatrixWorld();
    this.raycaster.setFromCamera(at, this.camera);
    for (const { object, point } of this.raycaster.intersectObjects(this.scene.children, true)) {
      let thing: THREE.Object3D | undefined;
      let seen = true;
      for (let up: THREE.Object3D | null = object; up; up = up.parent) {
        seen &&= up.visible;
        if (!thing && up.userData.holoObject) thing = up;
      }
      if (seen && thing) return { thing, point };
    }
    return undefined;
  }

  setupVR(renderer: THREE.WebGLRenderer) {
    const controller0 = renderer.xr.getController(0);
    const controller1 = renderer.xr.getController(1);

    controller0.addEventListener('selectstart', () =>
      this.onSelectStart('hand_right', controller0)
    );
    controller0.addEventListener('selectend', () => this.onSelectEnd('hand_right'));

    controller1.addEventListener('selectstart', () => this.onSelectStart('hand_left', controller1));
    controller1.addEventListener('selectend', () => this.onSelectEnd('hand_left'));

    this.controllers = [controller0, controller1];
    this.scene.add(controller0); // Add controller models/rays visually usually done differently but keeping simple
    this.scene.add(controller1);
  }

  private setupMouse() {
    this.canvas.addEventListener('mousemove', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      this.mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      // Move held object if any (simple drag)
      if (this.heldObject && this.isMouseDown) {
        // Complex logic needed for proper dragging, implementing simple follow for now
        // Or leave it to 'onUpdate' in traits
      }
    });

    this.canvas.addEventListener('mousedown', () => {
      this.isMouseDown = true;
      this.onSelectStart('mouse');
    });

    this.canvas.addEventListener('mouseup', () => {
      this.isMouseDown = false;
      this.onSelectEnd('mouse');
    });
  }

  onSelectStart(source: 'mouse' | 'hand_left' | 'hand_right', _controller?: THREE.Object3D) {
    if (this.hoveredObject) {
      this.heldObject = this.hoveredObject;
      this.heldObject.userData.isHeld = true; // Signal to traits
      this.dispatch('select_start', this.heldObject, source);

      if (this.heldObject.userData.grabbable) {
        this.dispatch('grab_start', this.heldObject, source);
      }
    }
  }

  onSelectEnd(source: 'mouse' | 'hand_left' | 'hand_right') {
    if (this.heldObject) {
      this.heldObject.userData.isHeld = false; // Signal to traits
      this.dispatch('select_end', this.heldObject, source);

      if (this.heldObject.userData.grabbable) {
        this.dispatch('grab_end', this.heldObject, source);
      }
      this.heldObject = null;
    }
  }

  update() {
    // Mouse Raycast
    this.raycaster.setFromCamera(this.mouse, this.camera);
    const intersects = this.raycaster.intersectObjects(this.scene.children, true);

    // Filter for interactable objects
    const hit = intersects.find(
      (i) =>
        i.object.userData.grabbable ||
        i.object.userData.interactable ||
        i.object.userData.holoObject
    );

    if (hit) {
      if (this.hoveredObject !== hit.object) {
        if (this.hoveredObject) {
          this.hoveredObject.userData.isHovered = false;
          this.dispatch('leave', this.hoveredObject, 'mouse');
        }
        this.hoveredObject = hit.object;
        this.hoveredObject.userData.isHovered = true;
        this.dispatch('hover', this.hoveredObject, 'mouse', hit.point);

        // Cursor hint
        this.canvas.style.cursor = 'pointer';
      }
    } else {
      if (this.hoveredObject) {
        this.hoveredObject.userData.isHovered = false;
        this.dispatch('leave', this.hoveredObject, 'mouse');
        this.hoveredObject = null;
        this.canvas.style.cursor = 'default';
      }
    }

    // VR Controller Raycasting would go here
  }

  private dispatch(
    _type: InputEvent['type'],
    _object: THREE.Object3D,
    _source: InputEvent['source'],
    _point?: THREE.Vector3
  ) {
    // Could emit global events or call methods on object if we had a component system
    // For now, setting userData properties acts as the communication bridge to Traits
    // Also logging for debug
    // console.log(`[Input] ${type} on ${object.name}`);
  }
}
