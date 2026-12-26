import { CompanyEvent, CompanyEventType } from '../types/ai';
import { generateId } from '../utils/formatters';

type EventListener = (event: CompanyEvent) => void;

class CompanyEventBus {
  private listeners = new Map<CompanyEventType | '*', Set<EventListener>>();

  subscribe(type: CompanyEventType | '*', listener: EventListener): () => void {
    const existing = this.listeners.get(type) ?? new Set<EventListener>();
    existing.add(listener);
    this.listeners.set(type, existing);
    return () => {
      existing.delete(listener);
    };
  }

  emit(event: CompanyEvent): void {
    const specific = this.listeners.get(event.type);
    if (specific) {
      specific.forEach((fn) => fn(event));
    }
    const wildcard = this.listeners.get('*');
    if (wildcard) {
      wildcard.forEach((fn) => fn(event));
    }
  }
}

export const companyEventBus = new CompanyEventBus();

export function createCompanyEvent(
  params: Omit<CompanyEvent, 'id' | 'timestamp' | 'processed'>,
): CompanyEvent {
  return {
    id: generateId('evt'),
    timestamp: new Date().toISOString(),
    processed: false,
    ...params,
  };
}
