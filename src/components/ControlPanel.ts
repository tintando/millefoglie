import { PAPER_SIZES, ExportConfig, DEFAULT_EXPORT_CONFIG, PackingExportConfig, DEFAULT_PACKING_EXPORT_CONFIG, PaperSize } from '../types/export';
import { SliceConfig } from '../types/slice';
import { AlignmentRod } from '../types/rod';
import { Ruler, segmentedSelect, bindNumberDefaults, setReadout, syncControls } from '../ui/controls';

export interface ControlPanelEvents {
  onThicknessChange?: (thickness: number) => void;
  onPaperSizeChange?: (paperSize: string) => void;
  onScaleChange?: (scale: number) => void;
  onShowFloatingChange?: (show: boolean) => void;
  onLiveIntersectionsChange?: (enabled: boolean) => void;
  onLabelCutChange?: (show: boolean) => void;
  onRodDiameterChange?: (diameter: number) => void;
  onSelectedRodDiameterChange?: (rodId: string, diameter: number) => void;
  onDeleteRod?: (rodId: string) => void;
  onRodSelect?: (rodId: string | null) => void;
  onRodVisibilityToggle?: (rodId: string) => void;
  onApplyRodChanges?: () => void;
  onExportZIP?: () => void;
  onExportPacked?: () => void;
  /** Any setting that changes what packing would produce */
  onPackingSettingsChange?: () => void;
}

export class ControlPanel {
  private events: ControlPanelEvents = {};
  private rodDiameter: number = 1.5;
  private selectedRodId: string | null = null;
  private defaultDiameter: number = 1.5;

  // DOM elements
  private thicknessSlider: HTMLInputElement;
  private thicknessValue: HTMLElement;
  private paperSizeSelect: HTMLSelectElement;
  private customPaperSizeDiv: HTMLElement;
  private customPaperWidthInput: HTMLInputElement;
  private customPaperHeightInput: HTMLInputElement;
  private scaleInput: HTMLInputElement;
  private showFloatingCheckbox: HTMLInputElement;
  private liveIntersectionsCheckbox: HTMLInputElement;
  private showLabelCutCheckbox: HTMLInputElement;
  private rodDiameterSlider: HTMLInputElement;
  private rodDiameterValue: HTMLElement;
  private rodList: HTMLElement;
  private applyRodChangesBtn: HTMLButtonElement | null = null;
  private applyRodNote: HTMLElement | null = null;
  private rodDiameterNote: HTMLElement | null;
  private updatePaperNote: () => void = () => {};
  private rodFits: (rod: AlignmentRod) => boolean = () => true;
  private exportZIPBtn: HTMLButtonElement;
  private exportPackedBtn: HTMLButtonElement;

  // Packing config elements
  private pieceSpacingInput: HTMLInputElement;
  private numberHeightInput: HTMLInputElement;
  private fastPackingCheckbox: HTMLInputElement;
  private sheetMarginSlider: HTMLInputElement;
  private sheetMarginValue: HTMLElement;

  constructor() {
    // Get DOM elements
    this.thicknessSlider = document.getElementById('thickness-slider') as HTMLInputElement;
    this.thicknessValue = document.getElementById('thickness-value') as HTMLElement;
    this.paperSizeSelect = document.getElementById('paper-size') as HTMLSelectElement;
    this.customPaperSizeDiv = document.getElementById('custom-paper-size') as HTMLElement;
    this.customPaperWidthInput = document.getElementById('custom-paper-width') as HTMLInputElement;
    this.customPaperHeightInput = document.getElementById('custom-paper-height') as HTMLInputElement;
    this.scaleInput = document.getElementById('scale-factor') as HTMLInputElement;
    this.showFloatingCheckbox = document.getElementById('show-floating') as HTMLInputElement;
    this.liveIntersectionsCheckbox = document.getElementById('live-intersections') as HTMLInputElement;
    this.showLabelCutCheckbox = document.getElementById('show-label-cut') as HTMLInputElement;
    this.rodDiameterSlider = document.getElementById('rod-diameter') as HTMLInputElement;
    this.rodDiameterValue = document.getElementById('rod-diameter-value') as HTMLElement;
    this.rodList = document.getElementById('rod-list') as HTMLElement;
    const dockToggle = document.getElementById('rod-dock-toggle');
    dockToggle?.addEventListener('click', () => {
      const dock = document.getElementById('rod-dock');
      const open = dockToggle.getAttribute('aria-expanded') !== 'true';
      dockToggle.setAttribute('aria-expanded', String(open));
      dock?.classList.toggle('collapsed', !open);
      const fold = document.getElementById('rod-dock-fold');
      if (fold) fold.textContent = open ? 'hide list' : 'show list';
    });
    this.rodDiameterNote = document.getElementById('rod-diameter-note');
    this.exportZIPBtn = document.getElementById('export-zip') as HTMLButtonElement;
    this.exportPackedBtn = document.getElementById('export-packed') as HTMLButtonElement;

    // Packing config elements
    this.pieceSpacingInput = document.getElementById('piece-spacing') as HTMLInputElement;
    this.numberHeightInput = document.getElementById('number-height') as HTMLInputElement;
    this.fastPackingCheckbox = document.getElementById('fast-packing') as HTMLInputElement;
    this.sheetMarginSlider = document.getElementById('sheet-margin') as HTMLInputElement;
    this.sheetMarginValue = document.getElementById('sheet-margin-value') as HTMLElement;

    this.setupEventListeners();

    // Drawn controls over the native inputs
    new Ruler(this.thicknessSlider, { defaultValue: 0.5, valueEl: this.thicknessValue, majors: 5 });
    new Ruler(this.rodDiameterSlider, { defaultValue: 1.5, valueEl: this.rodDiameterValue, majors: 5 });
    new Ruler(this.sheetMarginSlider, {
      defaultValue: DEFAULT_PACKING_EXPORT_CONFIG.margin,
      valueEl: this.sheetMarginValue,
      majors: 6,
    });
    const showMargin = () => setReadout(this.sheetMarginValue, this.sheetMarginSlider.value, 'mm');
    this.sheetMarginSlider.addEventListener('input', showMargin);
    showMargin();

    // Settings that change what packing gives: the sheets on screen go stale
    const packingInputs = [
      'piece-spacing', 'number-height', 'fast-packing', 'sheet-margin', 'paper-size',
      'custom-paper-width', 'custom-paper-height', 'scale-factor', 'show-label-cut',
    ];
    for (const id of packingInputs) {
      const el = document.getElementById(id);
      for (const type of ['input', 'change']) {
        el?.addEventListener(type, () => this.events.onPackingSettingsChange?.());
      }
    }
    segmentedSelect(this.paperSizeSelect, document.getElementById('paper-size-seg') as HTMLElement);
    bindNumberDefaults(document.getElementById('controls-container') ?? document);

    // The sheet's size, as a readout under the segmented line
    const updatePaperNote = () => {
      const note = document.getElementById('paper-size-note');
      if (!note) return;
      const { paperSize } = this.getExportConfig();
      note.innerHTML = `<span class="mono">${paperSize.width} × ${paperSize.height}</span> mm`;
    };
    this.paperSizeSelect.addEventListener('change', updatePaperNote);
    this.customPaperWidthInput.addEventListener('input', updatePaperNote);
    this.customPaperHeightInput.addEventListener('input', updatePaperNote);
    this.updatePaperNote = updatePaperNote;
    updatePaperNote();

    // Initialize custom paper size visibility based on current selection
    this.customPaperSizeDiv.style.display = this.paperSizeSelect.value === 'custom' ? 'block' : 'none';

    // Sync slider displays with actual values (fixes browser caching issues)
    const thickness = parseFloat(this.thicknessSlider.value);
    setReadout(this.thicknessValue, thickness.toFixed(2), 'mm');

    this.rodDiameter = parseFloat(this.rodDiameterSlider.value);
    this.defaultDiameter = this.rodDiameter;
    setReadout(this.rodDiameterValue, this.rodDiameter.toFixed(1), 'mm');
  }

  private setupEventListeners(): void {
    // Thickness slider - update display on input, but only fire change event on release
    this.thicknessSlider.addEventListener('input', () => {
      const value = parseFloat(this.thicknessSlider.value);
      setReadout(this.thicknessValue, value.toFixed(2), 'mm');
    });

    this.thicknessSlider.addEventListener('change', () => {
      const value = parseFloat(this.thicknessSlider.value);
      if (this.events.onThicknessChange) {
        this.events.onThicknessChange(value);
      }
    });

    // Paper size
    this.paperSizeSelect.addEventListener('change', () => {
      const isCustom = this.paperSizeSelect.value === 'custom';
      this.customPaperSizeDiv.style.display = isCustom ? 'block' : 'none';
      if (this.events.onPaperSizeChange) {
        this.events.onPaperSizeChange(this.paperSizeSelect.value);
      }
    });

    // Custom paper size inputs
    this.customPaperWidthInput.addEventListener('change', () => {
      if (this.events.onPaperSizeChange) {
        this.events.onPaperSizeChange('custom');
      }
    });

    this.customPaperHeightInput.addEventListener('change', () => {
      if (this.events.onPaperSizeChange) {
        this.events.onPaperSizeChange('custom');
      }
    });

    // Scale
    this.scaleInput.addEventListener('change', () => {
      const value = parseFloat(this.scaleInput.value);
      if (!isNaN(value) && value > 0) {
        if (this.events.onScaleChange) {
          this.events.onScaleChange(value);
        }
      }
    });

    // Show floating
    this.showFloatingCheckbox.addEventListener('change', () => {
      if (this.events.onShowFloatingChange) {
        this.events.onShowFloatingChange(this.showFloatingCheckbox.checked);
      }
    });

    // Live intersection preview while placing a rod
    this.liveIntersectionsCheckbox.addEventListener('change', () => {
      if (this.events.onLiveIntersectionsChange) {
        this.events.onLiveIntersectionsChange(this.liveIntersectionsCheckbox.checked);
      }
    });

    // Label cut checkbox
    this.showLabelCutCheckbox.addEventListener('change', () => {
      if (this.events.onLabelCutChange) {
        this.events.onLabelCutChange(this.showLabelCutCheckbox.checked);
      }
    });

    // Rod diameter
    this.rodDiameterSlider.addEventListener('input', () => {
      this.rodDiameter = parseFloat(this.rodDiameterSlider.value);
      setReadout(this.rodDiameterValue, this.rodDiameter.toFixed(1), 'mm');

      if (this.selectedRodId) {
        // Adjust diameter of selected rod
        if (this.events.onSelectedRodDiameterChange) {
          this.events.onSelectedRodDiameterChange(this.selectedRodId, this.rodDiameter);
        }
      } else {
        // Set diameter for new rods
        this.defaultDiameter = this.rodDiameter;
        if (this.events.onRodDiameterChange) {
          this.events.onRodDiameterChange(this.rodDiameter);
        }
      }
    });

    // Export buttons
    this.exportZIPBtn.addEventListener('click', () => {
      if (this.events.onExportZIP) {
        this.events.onExportZIP();
      }
    });

    this.exportPackedBtn.addEventListener('click', () => {
      if (this.events.onExportPacked) {
        this.events.onExportPacked();
      }
    });
  }

  setEvents(events: ControlPanelEvents): void {
    this.events = events;
  }

  getSliceConfig(): SliceConfig {
    return {
      thickness: parseFloat(this.thicknessSlider.value),
    };
  }

  getExportConfig(): ExportConfig {
    let paperSize: PaperSize;
    if (this.paperSizeSelect.value === 'custom') {
      paperSize = {
        name: 'Custom',
        width: parseFloat(this.customPaperWidthInput.value) || 210,
        height: parseFloat(this.customPaperHeightInput.value) || 297,
      };
    } else {
      paperSize = PAPER_SIZES[this.paperSizeSelect.value] || PAPER_SIZES.a4;
    }

    return {
      paperSize,
      scale: parseFloat(this.scaleInput.value) || 1,
      showLabelCut: this.showLabelCutCheckbox.checked,
      margin: DEFAULT_EXPORT_CONFIG.margin,
      strokeWidth: DEFAULT_EXPORT_CONFIG.strokeWidth,
    };
  }

  getRodDiameter(): number {
    return this.rodDiameter;
  }

  getPackingConfig(): PackingExportConfig {
    return {
      pieceSpacing: parseFloat(this.pieceSpacingInput.value) || DEFAULT_PACKING_EXPORT_CONFIG.pieceSpacing,
      rotationSteps: DEFAULT_PACKING_EXPORT_CONFIG.rotationSteps,
      numberHeight: parseFloat(this.numberHeightInput.value) || DEFAULT_PACKING_EXPORT_CONFIG.numberHeight,
      fastMode: this.fastPackingCheckbox.checked,
      margin: parseFloat(this.sheetMarginSlider.value),
    };
  }

  getShowFloating(): boolean {
    return this.showFloatingCheckbox.checked;
  }

  getLiveIntersections(): boolean {
    return this.liveIntersectionsCheckbox.checked;
  }

  updateRodList(rods: AlignmentRod[], hasPendingChanges: boolean = false, selectedRodId: string | null = null): void {
    this.rodList.innerHTML = '';
    const dock = document.getElementById('rod-dock');
    if (dock) dock.hidden = rods.length === 0;
    const dockCount = document.getElementById('rod-dock-count');
    if (dockCount) dockCount.textContent = `${rods.length} rod${rods.length === 1 ? '' : 's'}`;

    if (rods.length === 0) {
      this.rodList.innerHTML = '<p class="note">no rods yet · press + Rod above the model, then click on it</p>';
      this.applyRodChangesBtn = null;
      this.applyRodNote = null;
      return;
    }

    const fmt = (n: number) => n.toFixed(1).replace('-', '\u2212');

    // The rows scroll inside a box of their own, so a long list never pushes the
    // apply button and the groups below it off the page.
    const count = document.createElement('p');
    count.className = 'meta rod-count';
    count.textContent = `${rods.length} rod${rods.length === 1 ? '' : 's'}`;
    this.rodList.appendChild(count);
    const scroll = document.createElement('div');
    scroll.className = 'rod-scroll';
    scroll.tabIndex = -1;
    this.rodList.appendChild(scroll);
    let selectedItem: HTMLElement | null = null;

    rods.forEach((rod, index) => {
      const item = document.createElement('div');
      const isHidden = rod.hidden ?? false;
      item.className = 'rod-item' + (rod.id === selectedRodId ? ' selected' : '') + (isHidden ? ' is-hidden' : '');
      item.setAttribute('role', 'button');
      item.tabIndex = 0;
      item.title = rod.id === selectedRodId ? 'Selected: click to deselect' : 'Click to select this rod';
      item.innerHTML = `
        <span class="rod-name">Rod ${index + 1}</span>
        <span class="rod-coords"><span>${fmt(rod.position.x)}, ${fmt(rod.position.y)}<span class="u">mm</span></span>
          <span>z ${(rod.bottomZ * 100).toFixed(0)} to ${(rod.topZ * 100).toFixed(0)}<span class="u">%</span></span></span>
        <span class="rod-actions">
          <button type="button" class="link-btn visibility-btn" data-rod-id="${rod.id}" title="${isHidden ? 'Show this rod' : 'Hide this rod'}">${isHidden ? 'Show' : 'Hide'}</button>
          <button type="button" class="link-btn btn-destructive delete-btn" data-rod-id="${rod.id}" title="Delete this rod">Delete</button>
        </span>
      `;

      const toggleSelect = () => {
        // Toggle selection: deselect if already selected
        if (rod.id === selectedRodId) {
          this.events.onRodSelect?.(null);
        } else {
          this.events.onRodSelect?.(rod.id);
        }
      };

      // Click anywhere on item to select/deselect (except action buttons)
      item.addEventListener('click', (e) => {
        const target = e.target as HTMLElement;
        const isActionBtn = target.closest('.delete-btn') !== null || target.closest('.visibility-btn') !== null;
        if (!isActionBtn) toggleSelect();
      });
      item.addEventListener('keydown', (e) => {
        if (e.target !== item) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          toggleSelect();
        }
      });

      const visibilityBtn = item.querySelector('.visibility-btn');
      visibilityBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (this.events.onRodVisibilityToggle) {
          this.events.onRodVisibilityToggle(rod.id);
        }
      });

      const deleteBtn = item.querySelector('.delete-btn');
      deleteBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (this.events.onDeleteRod) {
          this.events.onDeleteRod(rod.id);
        }
      });

      // A rod that misses the model is a failed verdict, said in words too
      if (!this.rodFits(rod)) {
        const verdict = document.createElement('span');
        verdict.className = 'rod-verdict';
        verdict.textContent = '\u2717 misses the model: move or delete it';
        item.appendChild(verdict);
        item.querySelector('.rod-name')!.textContent = `\u2717 Rod ${index + 1}`;
        item.classList.add('bad');
      }

      scroll.appendChild(item);
      if (rod.id === selectedRodId) selectedItem = item;
    });
    // Keep the selected rod, or else the newest one, in view inside the list.
    const focusItem = selectedItem ?? (scroll.lastElementChild as HTMLElement | null);
    if (focusItem) scroll.scrollTop = focusItem.offsetTop - scroll.offsetTop - (scroll.clientHeight - focusItem.offsetHeight) / 2;

    // Apply button, with a note saying whether anything is staged
    const apply = document.createElement('div');
    apply.className = 'rod-apply';
    this.applyRodChangesBtn = document.createElement('button');
    this.applyRodChangesBtn.type = 'button';
    this.applyRodChangesBtn.className = 'btn';
    this.applyRodChangesBtn.textContent = 'Apply rod changes';
    this.applyRodChangesBtn.title = 'Re-slice and punch the rod holes through every layer';
    this.applyRodChangesBtn.addEventListener('click', () => {
      if (this.events.onApplyRodChanges) {
        this.events.onApplyRodChanges();
      }
    });
    this.applyRodNote = document.createElement('p');
    this.applyRodNote.className = 'note';
    apply.appendChild(this.applyRodChangesBtn);
    apply.appendChild(this.applyRodNote);
    this.rodList.appendChild(apply);
    this.setRodChangesPending(hasPendingChanges);
  }

  setRodChangesPending(pending: boolean): void {
    if (this.applyRodChangesBtn) {
      this.applyRodChangesBtn.disabled = !pending;
      this.applyRodChangesBtn.classList.toggle('pending', pending);
    }
    if (this.applyRodNote) {
      this.applyRodNote.classList.toggle('pending', pending);
      this.applyRodNote.textContent = pending
        ? 'edits staged · the layers do not have these holes yet'
        : 'every rod is cut into the layers';
    }
  }

  /** How the rod list learns whether each rod passes through the model. */
  setRodVerdict(fits: (rod: AlignmentRod) => boolean): void {
    this.rodFits = fits;
  }

  setSelectedRod(rodId: string | null, diameter?: number, label?: string): void {
    this.selectedRodId = rodId;
    if (this.rodDiameterNote) {
      this.rodDiameterNote.textContent = rodId ? `applies to ${label ?? 'the selected rod'}` : 'applies to new rods';
    }
    if (rodId && diameter !== undefined) {
      // Show selected rod's diameter
      this.rodDiameter = diameter;
      this.rodDiameterSlider.value = diameter.toString();
      setReadout(this.rodDiameterValue, diameter.toFixed(1), 'mm');
    } else if (!rodId) {
      // Restore default diameter for new rods
      this.rodDiameter = this.defaultDiameter;
      this.rodDiameterSlider.value = this.defaultDiameter.toString();
      setReadout(this.rodDiameterValue, this.defaultDiameter.toFixed(1), 'mm');
    }
    syncControls();
  }

  setExportEnabled(enabled: boolean): void {
    this.exportZIPBtn.disabled = !enabled;
    this.exportPackedBtn.disabled = !enabled;
  }

  // Setter methods for loading projects
  setSliceConfig(config: { thickness: number }): void {
    this.thicknessSlider.value = config.thickness.toString();
    setReadout(this.thicknessValue, config.thickness.toFixed(2), 'mm');
    syncControls();
  }

  setExportConfig(config: {
    paperSize: string;
    customPaperWidth?: number;
    customPaperHeight?: number;
    scale: number;
    showLabelCut: boolean;
  }): void {
    this.paperSizeSelect.value = config.paperSize;
    this.customPaperSizeDiv.style.display = config.paperSize === 'custom' ? 'block' : 'none';

    if (config.paperSize === 'custom') {
      if (config.customPaperWidth) {
        this.customPaperWidthInput.value = config.customPaperWidth.toString();
      }
      if (config.customPaperHeight) {
        this.customPaperHeightInput.value = config.customPaperHeight.toString();
      }
    }

    this.scaleInput.value = config.scale.toString();
    this.showLabelCutCheckbox.checked = config.showLabelCut;
    this.updatePaperNote();
    syncControls();
  }

  setPackingConfig(config: {
    pieceSpacing: number;
    numberHeight: number;
    fastMode: boolean;
    margin?: number;
  }): void {
    this.pieceSpacingInput.value = config.pieceSpacing.toString();
    this.numberHeightInput.value = config.numberHeight.toString();
    this.fastPackingCheckbox.checked = config.fastMode;
    this.sheetMarginSlider.value = String(config.margin ?? DEFAULT_PACKING_EXPORT_CONFIG.margin);
    setReadout(this.sheetMarginValue, this.sheetMarginSlider.value, 'mm');
    syncControls();
  }

  setShowFloating(show: boolean): void {
    this.showFloatingCheckbox.checked = show;
  }

  setRodDiameter(diameter: number): void {
    this.rodDiameter = diameter;
    this.defaultDiameter = diameter;
    this.rodDiameterSlider.value = diameter.toString();
    setReadout(this.rodDiameterValue, diameter.toFixed(1), 'mm');
    syncControls();
  }
}
