/** Wristbands, badges, cards and lanyards we order for events: the choices, shared by the request form and the staff console. */
import type { SupplyKind, SupplyStatus } from './types.ts';

export const SUPPLY_KIND_LABEL: Record<SupplyKind, string> = { wristband: 'Wristbands', badge: 'Badges', card: 'Cards', lanyard: 'Lanyards' };
export const SUPPLY_MATERIALS: Record<SupplyKind, string[]> = {
	wristband: ['tyvek', 'vinyl', 'silicone', 'fabric', 'not_sure'],
	badge: ['paper', 'pvc', 'not_sure'],
	card: ['pvc', 'paper', 'not_sure'],
	lanyard: ['polyester', 'not_sure']
};
export const MATERIAL_LABEL: Record<string, string> = {
	tyvek: 'Tyvek (paper-like, single use)',
	vinyl: 'Vinyl (sturdier, single use)',
	silicone: 'Silicone (reusable)',
	fabric: 'Fabric (woven, for multi-day events)',
	paper: 'Paper or card stock',
	pvc: 'Plastic (PVC)',
	polyester: 'Polyester',
	not_sure: 'Not sure: suggest one'
};
export const SUPPLY_STATUS_LABEL: Record<SupplyStatus, string> = { submitted: 'Submitted', quoted: 'Quoted', ordered: 'Ordered', shipped: 'Shipped', done: 'Delivered', cancelled: 'Cancelled' };
