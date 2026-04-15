import React, { Component, ErrorInfo, ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Uncaught error:', error, errorInfo);
  }

  public render() {
    if (this.state.hasError) {
      let errorMessage = this.state.error?.message || 'An unexpected error occurred.';
      let isFirestoreError = false;
      let firestoreInfo = null;

      try {
        if (errorMessage.startsWith('{')) {
          firestoreInfo = JSON.parse(errorMessage);
          isFirestoreError = true;
          errorMessage = `Firestore Permission Error: ${firestoreInfo.error}`;
        }
      } catch (e) {
        // Not a JSON error
      }

      return (
        <div className="min-h-screen flex items-center justify-center bg-[#F8F9FA] p-6 text-center">
          <div className="max-w-md w-full bg-white rounded-3xl p-8 border border-[#DADCE0] shadow-sm">
            <div className="w-16 h-16 bg-red-100 text-red-600 rounded-full flex items-center justify-center mx-auto mb-6">
              <svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
            </div>
            <h1 className="text-2xl font-medium text-[#202124] mb-4">
              {isFirestoreError ? 'Permission Denied' : 'Something went wrong'}
            </h1>
            <p className="text-[#5F6368] mb-8">
              {isFirestoreError 
                ? "You don't have permission to access this resource. Please ensure you are logged in with an authorized account."
                : "The application encountered an unexpected error. Please try refreshing the page."}
            </p>
            <button
              onClick={() => window.location.reload()}
              className="w-full py-3 bg-[#0066A1] text-white rounded-full font-medium hover:bg-[#00558A] transition-colors"
            >
              Refresh Page
            </button>
            {(import.meta.env.MODE === 'development' || isFirestoreError) && (
              <div className="mt-8 text-left">
                <p className="text-xs font-bold text-gray-400 uppercase mb-2">Error Details</p>
                <pre className="p-4 bg-gray-100 rounded-xl text-xs overflow-auto max-h-40 text-red-600">
                  {isFirestoreError ? JSON.stringify(firestoreInfo, null, 2) : errorMessage}
                </pre>
              </div>
            )}
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
