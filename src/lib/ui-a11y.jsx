import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';

let activeScrollLocks = 0;
let savedDocumentOverflow = '';

export const useScrollLock = (locked) => {
  useEffect(() => {
    if (!locked) return undefined;
    if (activeScrollLocks === 0) {
      savedDocumentOverflow = document.documentElement.style.overflow;
      document.documentElement.style.overflow = 'hidden';
    }
    activeScrollLocks += 1;
    return () => {
      activeScrollLocks = Math.max(0, activeScrollLocks - 1);
      if (activeScrollLocks === 0) {
        document.documentElement.style.overflow = savedDocumentOverflow;
      }
    };
  }, [locked]);
};

export const useFocusTrap = (containerRef, isOpen) => {
  useEffect(() => {
    if (!isOpen) return undefined;
    const container = containerRef.current;
    if (!container) return undefined;

    const previousFocus = document.activeElement;
    const getFocusable = () => [...container.querySelectorAll(
      'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'
    )].filter(element => element.getClientRects().length > 0);

    const focusFirst = () => {
      const target = getFocusable()[0] || container;
      if (target && typeof target.focus === 'function') {
        target.focus();
      }
    };

    const handleTab = (event) => {
      if (event.key !== 'Tab') return;
      const focusable = getFocusable();
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first) {
        event.preventDefault();
        if (typeof container.focus === 'function') container.focus();
      } else if (event.shiftKey && (document.activeElement === first || document.activeElement === container)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    const containFocus = (event) => {
      if (!container.contains(event.target)) {
        focusFirst();
      }
    };

    const rafId = requestAnimationFrame(() => {
      if (container.isConnected && !container.contains(document.activeElement)) {
        focusFirst();
      }
    });

    container.addEventListener('keydown', handleTab);
    document.addEventListener('focusin', containFocus);

    return () => {
      cancelAnimationFrame(rafId);
      container.removeEventListener('keydown', handleTab);
      document.removeEventListener('focusin', containFocus);
      if (previousFocus && previousFocus.isConnected && typeof previousFocus.focus === 'function') {
        previousFocus.focus();
      }
    };
  }, [containerRef, isOpen]);
};

export const useInert = (ref, isInert) => {
  useEffect(() => {
    if (ref.current) {
      ref.current.inert = Boolean(isInert);
    }
  }, [ref, isInert]);
};

export const ConfirmDialog = ({
  isOpen,
  title,
  message,
  confirmLabel = 'Подтвердить',
  cancelLabel = 'Отмена',
  danger = false,
  isAlert = false,
  onConfirm,
  onCancel
}) => {
  const dialogRef = useRef(null);
  useScrollLock(isOpen);
  useFocusTrap(dialogRef, isOpen);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        if (isAlert) onConfirm?.();
        else onCancel?.();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, isAlert, onConfirm, onCancel]);

  if (!isOpen) return null;

  const dialogMarkup = (
    <div
      className="app-confirm-backdrop"
      onClick={() => (isAlert ? onConfirm?.() : onCancel?.())}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        ref={dialogRef}
        className="app-confirm-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="app-confirm-title"
        aria-describedby={message ? 'app-confirm-message' : undefined}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <h2 id="app-confirm-title" className="app-confirm-title">
          {title || 'Подтвердите действие'}
        </h2>
        {message && (
          <p id="app-confirm-message" className="app-confirm-message">
            {message}
          </p>
        )}
        <div className="app-confirm-actions">
          {!isAlert && (
            <button
              type="button"
              className="app-confirm-btn secondary"
              onClick={onCancel}
            >
              {cancelLabel}
            </button>
          )}
          <button
            type="button"
            className={`app-confirm-btn ${danger ? 'danger' : 'primary'}`}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(dialogMarkup, document.body) : dialogMarkup;
};

export const useConfirmDialog = () => {
  const [dialogState, setDialogState] = useState(null);
  const resolverRef = useRef(null);

  useEffect(() => () => {
    if (resolverRef.current) {
      resolverRef.current(false);
      resolverRef.current = null;
    }
  }, []);

  const confirm = useCallback((options = {}) => {
    const opts = typeof options === 'string' ? { message: options } : options;
    if (resolverRef.current) {
      resolverRef.current(false);
      resolverRef.current = null;
    }
    return new Promise((resolve) => {
      resolverRef.current = resolve;
      setDialogState({
        title: opts.title || 'Подтвердите действие',
        message: opts.message || '',
        confirmLabel: opts.confirmLabel || 'Подтвердить',
        cancelLabel: opts.cancelLabel || 'Отмена',
        danger: Boolean(opts.danger),
        isAlert: false
      });
    });
  }, []);

  const alert = useCallback((options = {}) => {
    const opts = typeof options === 'string' ? { message: options } : options;
    if (resolverRef.current) {
      resolverRef.current(false);
      resolverRef.current = null;
    }
    return new Promise((resolve) => {
      resolverRef.current = () => resolve();
      setDialogState({
        title: opts.title || 'Уведомление',
        message: opts.message || '',
        confirmLabel: opts.confirmLabel || 'Понятно',
        cancelLabel: '',
        danger: false,
        isAlert: true
      });
    });
  }, []);

  const handleConfirm = useCallback(() => {
    const resolve = resolverRef.current;
    resolverRef.current = null;
    setDialogState(null);
    if (resolve) resolve(true);
  }, []);

  const handleCancel = useCallback(() => {
    const resolve = resolverRef.current;
    resolverRef.current = null;
    setDialogState(null);
    if (resolve) resolve(false);
  }, []);

  const confirmModal = (
    <ConfirmDialog
      isOpen={Boolean(dialogState)}
      title={dialogState?.title}
      message={dialogState?.message}
      confirmLabel={dialogState?.confirmLabel}
      cancelLabel={dialogState?.cancelLabel}
      danger={dialogState?.danger}
      isAlert={dialogState?.isAlert}
      onConfirm={handleConfirm}
      onCancel={handleCancel}
    />
  );

  return {
    confirm,
    alert,
    confirmModal,
    isConfirmOpen: Boolean(dialogState)
  };
};
