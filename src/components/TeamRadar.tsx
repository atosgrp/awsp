import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { GoogleMap, useJsApiLoader, Marker, InfoWindow } from '@react-google-maps/api';
import { MapPin, Navigation, Loader2, Mic, X, Trash2, CheckCircle2 } from 'lucide-react';
import { User, TeamPin } from '../types';
import { teamRadarService } from '../services/teamRadarService';
import { DEFAULT_SITE_CONFIG, siteConfigService } from '../services/siteConfigService';
import { motion, AnimatePresence } from 'motion/react';

interface TeamRadarProps {
  user: User;
}

const MANDALAY_BAY_CENTER = {
  lat: 36.0917,
  lng: -115.1751
};

const mapContainerStyle = {
  width: '100%',
  height: '100%'
};

const QUICK_TAGS = [
  'On Booth Duty',
  'In a Session',
  'Client Meeting',
  'Grabbing Food',
  'Swag Hunting'
];

export default function TeamRadar({ user }: TeamRadarProps) {
  const [pins, setPins] = useState<TeamPin[]>([]);
  const [isCheckingIn, setIsCheckingIn] = useState(false);
  const [showCheckInModal, setShowCheckInModal] = useState(false);
  const [currentLocation, setCurrentLocation] = useState<{lat: number, lng: number} | null>(null);
  const [note, setNote] = useState('');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [selectedPin, setSelectedPin] = useState<TeamPin | null>(null);
  const [isListening, setIsListening] = useState(false);
  const [siteConfig, setSiteConfig] = useState(DEFAULT_SITE_CONFIG);
  const [mapCenter, setMapCenter] = useState(MANDALAY_BAY_CENTER);
  const boothPosition = useMemo(() => ({
    lat: siteConfig.boothLat ?? MANDALAY_BAY_CENTER.lat,
    lng: siteConfig.boothLng ?? MANDALAY_BAY_CENTER.lng,
  }), [siteConfig.boothLat, siteConfig.boothLng]);

  // We need to use import.meta.env.VITE_GOOGLE_MAPS_API_KEY
  // If it's not provided, we can't load the map.
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

  const { isLoaded, loadError } = useJsApiLoader({
    id: 'google-map-script',
    googleMapsApiKey: apiKey
  });

  const mapRef = useRef<google.maps.Map | null>(null);

  const onLoad = useCallback(function callback(map: google.maps.Map) {
    mapRef.current = map;
  }, []);

  const onUnmount = useCallback(function callback(map: google.maps.Map) {
    mapRef.current = null;
  }, []);

  useEffect(() => {
    const unsubscribe = teamRadarService.subscribeToPins((updatedPins) => {
      setPins(updatedPins);
    });
    const unsubscribeSite = siteConfigService.subscribeToSiteConfig(setSiteConfig);
    return () => {
      unsubscribe();
      unsubscribeSite();
    };
  }, []);

  useEffect(() => {
    if (!isLoaded || !window.google?.maps?.Geocoder || !siteConfig.location.trim()) return;
    const geocoder = new window.google.maps.Geocoder();
    geocoder.geocode({ address: siteConfig.location }, (results, status) => {
      if (status !== 'OK' || !results?.[0]?.geometry?.location) return;
      const location = results[0].geometry.location;
      setMapCenter({ lat: location.lat(), lng: location.lng() });
    });
  }, [isLoaded, siteConfig.location]);

  const handleCheckInClick = () => {
    if (!navigator.geolocation) {
      alert('Geolocation is not supported by your browser');
      return;
    }

    setIsCheckingIn(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setCurrentLocation({
          lat: position.coords.latitude,
          lng: position.coords.longitude
        });
        setIsCheckingIn(false);
        setShowCheckInModal(true);
      },
      (error) => {
        console.error("Error getting location", error);
        alert('Unable to retrieve your location. Please ensure location permissions are granted.');
        setIsCheckingIn(false);
      },
      { enableHighAccuracy: true }
    );
  };

  const toggleTag = (tag: string) => {
    if (selectedTags.includes(tag)) {
      setSelectedTags(selectedTags.filter(t => t !== tag));
    } else {
      setSelectedTags([...selectedTags, tag]);
    }
  };

  const submitCheckIn = async () => {
    if (!currentLocation) return;

    const userName = user.firstName && user.lastName 
      ? `${user.firstName} ${user.lastName.charAt(0)}.`
      : user.email.split('@')[0];

    try {
      await teamRadarService.addOrUpdatePin({
        userId: user.id,
        userEmail: user.email,
        userName: userName,
        lat: currentLocation.lat,
        lng: currentLocation.lng,
        note,
        tags: selectedTags,
        timestamp: Date.now()
      });
      setShowCheckInModal(false);
      setNote('');
      setSelectedTags([]);
      
      if (mapRef.current) {
        mapRef.current.panTo(currentLocation);
        mapRef.current.setZoom(18);
      }
    } catch (error) {
      console.error("Failed to check in", error);
      alert("Failed to save check-in.");
    }
  };

  const handleDeleteMyPin = async () => {
    try {
      await teamRadarService.deletePin(user.id);
      setSelectedPin(null);
    } catch (error) {
      console.error("Failed to delete pin", error);
    }
  };

  const handleClearAll = async () => {
    if (window.confirm("Are you sure you want to clear all pins?")) {
      try {
        await teamRadarService.clearAllPins();
      } catch (error) {
        console.error("Failed to clear pins", error);
      }
    }
  };

  const toggleListen = () => {
    if (isListening) {
      setIsListening(false);
      return;
    }

    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      alert("Speech recognition is not supported in this browser.");
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.continuous = false;
    recognition.interimResults = false;

    recognition.onstart = () => {
      setIsListening(true);
    };

    recognition.onresult = (event: any) => {
      const transcript = event.results[0][0].transcript;
      setNote(prev => prev ? `${prev} ${transcript}` : transcript);
    };

    recognition.onerror = (event: any) => {
      console.error("Speech recognition error", event.error);
      setIsListening(false);
    };

    recognition.onend = () => {
      setIsListening(false);
    };

    recognition.start();
  };

  const getTimeAgo = (timestamp: number) => {
    const diff = Math.floor((Date.now() - timestamp) / 60000);
    if (diff < 1) return 'Just now';
    if (diff === 1) return '1 min ago';
    if (diff < 60) return `${diff} mins ago`;
    const hours = Math.floor(diff / 60);
    return `${hours} hour${hours > 1 ? 's' : ''} ago`;
  };

  const isStale = (timestamp: number) => {
    return (Date.now() - timestamp) > 60 * 60 * 1000; // 60 minutes
  };

  if (loadError) {
    return <div className="p-8 text-center text-red-500">Error loading maps</div>;
  }

  if (!apiKey) {
    return (
      <div className="max-w-4xl mx-auto p-8 text-center">
        <div className="bg-yellow-50 border border-yellow-200 rounded-2xl p-8">
          <MapPin size={48} className="mx-auto text-yellow-500 mb-4" />
          <h2 className="text-2xl font-medium text-yellow-800 mb-2">Google Maps API Key Required</h2>
          <p className="text-yellow-700 mb-4">
            To use the Team Radar feature, you need to provide a Google Maps API Key.
          </p>
          <p className="text-sm text-yellow-600">
            Please add <code className="bg-yellow-100 px-2 py-1 rounded">VITE_GOOGLE_MAPS_API_KEY</code> to your environment variables.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-[calc(100vh-64px)] flex flex-col relative">
      <div className="flex-1 relative">
        {!isLoaded ? (
          <div className="absolute inset-0 flex items-center justify-center bg-gray-50">
            <Loader2 className="animate-spin text-[#0066A1]" size={48} />
          </div>
        ) : (
          <GoogleMap
            mapContainerStyle={mapContainerStyle}
            center={mapCenter}
            zoom={16}
            onLoad={onLoad}
            onUnmount={onUnmount}
            options={{
              mapTypeControl: false,
              streetViewControl: false,
              fullscreenControl: false,
              styles: [
                {
                  featureType: "poi.business",
                  stylers: [{ visibility: "off" }]
                }
              ]
            }}
          >
            {/* Atos Booth Anchor */}
            <Marker
              position={boothPosition}
              icon={{
                path: 'M 125,5 155,90 245,90 175,145 200,230 125,180 50,230 75,145 5,90 95,90 z', // Star path
                fillColor: '#FFD700', // Gold
                fillOpacity: 1,
                strokeColor: '#B8860B',
                strokeWeight: 1,
                scale: 0.1,
                anchor: new google.maps.Point(125, 125)
              }}
              title={`${siteConfig.partner} Booth`}
            />

            {/* Teammate Pins */}
            {pins.map(pin => (
              <Marker
                key={pin.id}
                position={{ lat: pin.lat, lng: pin.lng }}
                onClick={() => setSelectedPin(pin)}
                icon={{
                  path: google.maps.SymbolPath.CIRCLE,
                  fillColor: '#0066A1',
                  fillOpacity: isStale(pin.timestamp) ? 0.4 : 1,
                  strokeColor: '#FFFFFF',
                  strokeWeight: 2,
                  scale: 12,
                }}
                label={{
                  text: pin.userName.substring(0, 2).toUpperCase(),
                  color: '#FFFFFF',
                  fontSize: '10px',
                  fontWeight: 'bold'
                }}
              />
            ))}

            {/* Info Window */}
            {selectedPin && (
              <InfoWindow
                position={{ lat: selectedPin.lat, lng: selectedPin.lng }}
                onCloseClick={() => setSelectedPin(null)}
                options={{ pixelOffset: new google.maps.Size(0, -15) }}
              >
                <div className="p-2 max-w-[200px]">
                  <h3 className="font-bold text-[#202124]">{selectedPin.userName}</h3>
                  <p className="text-xs text-[#5F6368] mb-2">{getTimeAgo(selectedPin.timestamp)}</p>
                  
                  {selectedPin.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1 mb-2">
                      {selectedPin.tags.map(tag => (
                        <span key={tag} className="px-1.5 py-0.5 bg-[#E6F0F6] text-[#0066A1] text-[10px] rounded-full font-medium">
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}
                  
                  {selectedPin.note && (
                    <p className="text-sm text-[#202124] italic">"{selectedPin.note}"</p>
                  )}

                  {selectedPin.userId === user.id && (
                    <button 
                      onClick={handleDeleteMyPin}
                      className="mt-3 text-xs text-red-600 hover:text-red-800 flex items-center gap-1"
                    >
                      <Trash2 size={12} /> Remove my pin
                    </button>
                  )}
                </div>
              </InfoWindow>
            )}
          </GoogleMap>
        )}

        {/* Check-In Button */}
        <div className="absolute bottom-8 left-1/2 -translate-x-1/2 z-10">
          <button
            onClick={handleCheckInClick}
            disabled={isCheckingIn}
            className="bg-[#0066A1] text-white px-8 py-4 rounded-full font-bold shadow-lg hover:bg-[#00558A] hover:shadow-xl transition-all flex items-center gap-2 disabled:opacity-70"
          >
            {isCheckingIn ? <Loader2 className="animate-spin" size={24} /> : <MapPin size={24} />}
            {isCheckingIn ? 'Locating...' : 'Check-In'}
          </button>
        </div>
      </div>

      {/* Admin View: List of active pins */}
      {user.role === 'admin' && pins.length > 0 && (
        <div className="bg-white border-t border-[#DADCE0] p-4 max-h-48 overflow-y-auto">
          <div className="flex justify-between items-center mb-4 max-w-6xl mx-auto">
            <h3 className="font-medium text-[#202124]">Active Team Pins ({pins.length})</h3>
            <button 
              onClick={handleClearAll}
              className="text-sm text-red-600 hover:text-red-800 flex items-center gap-1"
            >
              <Trash2 size={16} /> Clear All
            </button>
          </div>
          <div className="max-w-6xl mx-auto grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {pins.map(pin => (
              <div key={pin.id} className={`p-3 rounded-xl border ${isStale(pin.timestamp) ? 'bg-gray-50 border-gray-200 opacity-60' : 'bg-[#F8F9FA] border-[#DADCE0]'}`}>
                <div className="flex justify-between items-start mb-1">
                  <span className="font-medium text-sm text-[#202124]">{pin.userName}</span>
                  <span className="text-xs text-[#5F6368]">{getTimeAgo(pin.timestamp)}</span>
                </div>
                <div className="flex flex-wrap gap-1 mb-1">
                  {pin.tags.map(tag => (
                    <span key={tag} className="px-1.5 py-0.5 bg-[#E6F0F6] text-[#0066A1] text-[10px] rounded-full">
                      {tag}
                    </span>
                  ))}
                </div>
                {pin.note && <p className="text-xs text-[#5F6368] truncate">"{pin.note}"</p>}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Check-In Modal */}
      <AnimatePresence>
        {showCheckInModal && (
          <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-3xl w-full max-w-md overflow-hidden shadow-2xl"
            >
              <div className="p-6 border-b border-[#DADCE0] flex justify-between items-center bg-[#F8F9FA]">
                <h3 className="text-xl font-medium text-[#202124]">What's the vibe?</h3>
                <button onClick={() => setShowCheckInModal(false)} className="text-[#5F6368] hover:bg-[#E8EAED] p-2 rounded-full transition-colors">
                  <X size={20} />
                </button>
              </div>
              
              <div className="p-6 space-y-6">
                <div>
                  <label className="block text-sm font-medium text-[#5F6368] mb-3">Quick Tags</label>
                  <div className="flex flex-wrap gap-2">
                    {QUICK_TAGS.map(tag => (
                      <button
                        key={tag}
                        onClick={() => toggleTag(tag)}
                        className={`px-3 py-1.5 rounded-full text-sm font-medium transition-colors border ${
                          selectedTags.includes(tag)
                            ? 'bg-[#E6F0F6] text-[#0066A1] border-[#0066A1]'
                            : 'bg-white text-[#5F6368] border-[#DADCE0] hover:bg-[#F8F9FA]'
                        }`}
                      >
                        {tag}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-[#5F6368] mb-2">Custom Note</label>
                  <div className="relative">
                    <textarea
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="e.g., Amazing demo of Gemini 3 here in South Hall!"
                      className="w-full p-3 pr-12 border border-[#DADCE0] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0066A1]/20 focus:border-[#0066A1] resize-none h-24 text-sm"
                    />
                    <button
                      onClick={toggleListen}
                      className={`absolute right-3 bottom-3 p-2 rounded-full transition-colors ${
                        isListening ? 'bg-red-100 text-red-600 animate-pulse' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                      }`}
                    >
                      <Mic size={16} />
                    </button>
                  </div>
                </div>

                <button
                  onClick={submitCheckIn}
                  className="w-full bg-[#0066A1] text-white py-3 rounded-xl font-medium hover:bg-[#00558A] transition-colors flex items-center justify-center gap-2"
                >
                  <CheckCircle2 size={20} />
                  Drop Pin
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
