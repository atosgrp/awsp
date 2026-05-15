import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { User, BingoBoard, TeamPin, LiveBriefing } from '../types';
import { leadService } from '../services/leadService';
import { bingoService } from '../services/bingoService';
import { teamRadarService } from '../services/teamRadarService';
import { intelService } from '../services/intelService';
import { DEFAULT_SITE_CONFIG, siteConfigService } from '../services/siteConfigService';
import { Camera, Mic, Mail, Image as ImageIcon, MapPin, Loader2, Sparkles, ChevronRight, Trophy, Target, Users, Globe } from 'lucide-react';
import { GoogleMap, useJsApiLoader, Marker } from '@react-google-maps/api';
import { motion } from 'motion/react';

interface HomeDashboardProps {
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

export default function HomeDashboard({ user }: HomeDashboardProps) {
  const navigate = useNavigate();
  const [leadsCount, setLeadsCount] = useState(0);
  const [bingoBoard, setBingoBoard] = useState<BingoBoard | null>(null);
  const [teamPins, setTeamPins] = useState<TeamPin[]>([]);
  const [liveUpdates, setLiveUpdates] = useState<LiveBriefing[]>([]);
  const [isLoadingUpdates, setIsLoadingUpdates] = useState(true);
  const [isCheckingIn, setIsCheckingIn] = useState(false);
  const [rank, setRank] = useState(0);
  const [siteConfig, setSiteConfig] = useState(DEFAULT_SITE_CONFIG);
  const [mapCenter, setMapCenter] = useState(MANDALAY_BAY_CENTER);
  const boothPosition = useMemo(() => ({
    lat: siteConfig.boothLat ?? MANDALAY_BAY_CENTER.lat,
    lng: siteConfig.boothLng ?? MANDALAY_BAY_CENTER.lng,
  }), [siteConfig.boothLat, siteConfig.boothLng]);

  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
  const { isLoaded } = useJsApiLoader({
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
    const unsubscribeSite = siteConfigService.subscribeToSiteConfig(setSiteConfig);

    // Fetch Leads Count
    const unsubscribeLeads = leadService.subscribeToLeads(user.id, (leads) => {
      setLeadsCount(leads.length);
    });

    // Fetch Bingo Board
    const unsubscribeBingo = bingoService.subscribeToBoard(user.id, (board) => {
      setBingoBoard(board);
    });

    // Fetch Team Pins
    const unsubscribePins = teamRadarService.subscribeToPins((pins) => {
      setTeamPins(pins);
    });

    // Subscribe to Live Briefings — server-side ingestion is the sole Gemini
    // call path; the client simply reads what is already persisted in Firestore.
    const unsubscribeBriefings = intelService.subscribeToBriefings((updates) => {
      setLiveUpdates(updates);
      setIsLoadingUpdates(false);
    });

    return () => {
      unsubscribeLeads();
      unsubscribeBingo();
      unsubscribePins();
      unsubscribeBriefings();
      unsubscribeSite();
    };
  }, [user.id]);

  useEffect(() => {
    if (!isLoaded || !window.google?.maps?.Geocoder || !siteConfig.location.trim()) return;
    const geocoder = new window.google.maps.Geocoder();
    geocoder.geocode({ address: siteConfig.location }, (results, status) => {
      if (status !== 'OK' || !results?.[0]?.geometry?.location) return;
      const location = results[0].geometry.location;
      setMapCenter({ lat: location.lat(), lng: location.lng() });
    });
  }, [isLoaded, siteConfig.location]);

  const handleQuickCheckIn = (locationName: string, lat: number, lng: number) => {
    setIsCheckingIn(true);
    
    const userName = user.firstName && user.lastName 
      ? `${user.firstName} ${user.lastName.charAt(0)}.`
      : user.email.split('@')[0];

    teamRadarService.addOrUpdatePin({
      userId: user.id,
      userEmail: user.email,
      userName: userName,
      lat,
      lng,
      note: `At ${locationName}`,
      tags: ['Quick Check-In'],
      timestamp: Date.now()
    }).then(() => {
      setIsCheckingIn(false);
      if (mapRef.current) {
        mapRef.current.panTo({ lat, lng });
        mapRef.current.setZoom(18);
      }
    }).catch(err => {
      console.error("Check-in failed", err);
      setIsCheckingIn(false);
    });
  };

  const uncompletedTiles = bingoBoard?.tiles.filter(t => !t.completed).slice(0, 3) || [];

  return (
    <div className="max-w-7xl mx-auto p-4 md:p-8 space-y-8">
      {/* 1. THE TOP HUD */}
      <div className="mb-8">
        <h1 className="text-3xl font-medium text-[#202124] mb-2">
          Good {new Date().getHours() < 12 ? 'Morning' : 'Afternoon'}, {user.firstName || user.email.split('@')[0]}! Ready for Day 1?
        </h1>
        <p className="text-[#5F6368] mb-6">Here's your event pulse.</p>
        
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-white rounded-2xl p-6 border border-[#DADCE0] shadow-sm flex items-center gap-4">
            <div className="w-12 h-12 bg-[#E6F0F6] rounded-full flex items-center justify-center text-[#0066A1]">
              <Users size={24} />
            </div>
            <div>
              <p className="text-sm text-[#5F6368] font-medium uppercase tracking-wider">Leads</p>
              <p className="text-3xl font-bold text-[#202124]">{leadsCount}</p>
            </div>
          </div>
          
          <div className="bg-white rounded-2xl p-6 border border-[#DADCE0] shadow-sm flex items-center gap-4">
            <div className="w-12 h-12 bg-[#E6F0F6] rounded-full flex items-center justify-center text-[#0066A1]">
              <Target size={24} />
            </div>
            <div>
              <p className="text-sm text-[#5F6368] font-medium uppercase tracking-wider">Bingo</p>
              <p className="text-3xl font-bold text-[#202124]">{bingoBoard?.completedCount || 0}/25</p>
            </div>
          </div>

          <div className="bg-white rounded-2xl p-6 border border-[#DADCE0] shadow-sm flex items-center gap-4">
            <div className="w-12 h-12 bg-[#E6F0F6] rounded-full flex items-center justify-center text-[#0066A1]">
              <Trophy size={24} />
            </div>
            <div>
              <p className="text-sm text-[#5F6368] font-medium uppercase tracking-wider">Atos Rank</p>
              <p className="text-3xl font-bold text-[#202124]">#3</p>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2 space-y-8">
          {/* 2. THE "LIVE PULSE" SECTION */}
          <div className="bg-white rounded-3xl p-6 border border-[#DADCE0] shadow-sm">
            <div className="flex items-center gap-2 mb-4">
              <Sparkles className="text-[#0066A1]" size={24} />
              <h2 className="text-xl font-medium text-[#202124]">Live Pulse</h2>
            </div>
            
            {isLoadingUpdates && liveUpdates.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-8 text-[#5F6368]">
                <Loader2 className="animate-spin mb-2 text-[#0066A1]" size={24} />
                <span className="text-sm">Fetching latest updates...</span>
              </div>
            ) : liveUpdates.length > 0 ? (
              <div className="space-y-4">
                <div className="flex overflow-x-auto pb-4 gap-4 snap-x">
                  {liveUpdates.slice(0, 5).map((update) => (
                    <div key={update.id} className="min-w-[320px] max-w-[320px] bg-[#F8F9FA] rounded-2xl p-5 border border-[#DADCE0] snap-start shrink-0 flex flex-col gap-3">
                      <div>
                        <h4 className="font-medium text-[#202124] text-sm mb-1 line-clamp-1">{update.title}</h4>
                        <p className="text-xs text-[#5F6368] line-clamp-2">{update.summary}</p>
                      </div>
                      
                      <div className="bg-[#0066A1] text-white p-2.5 rounded-lg">
                        <h5 className="text-[9px] font-bold uppercase tracking-wider mb-1 opacity-80">Strategy</h5>
                        <p className="text-[11px] leading-tight line-clamp-2">{update.atos_strategic_value}</p>
                      </div>

                      <div className="bg-[#E6F0F6] border border-[#0066A1]/10 p-2.5 rounded-lg">
                        <h5 className="text-[9px] font-bold uppercase tracking-wider mb-1 text-[#0066A1] opacity-80">Icebreaker</h5>
                        <p className="text-[11px] italic text-[#202124] line-clamp-2">"{update.outreach_icebreaker_text}"</p>
                      </div>
                    </div>
                  ))}
                </div>
                <button 
                  onClick={() => navigate('/pulse')}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-[#E6F0F6] text-[#0066A1] rounded-full text-sm font-medium hover:bg-[#D3E3F1] transition-colors"
                >
                  <Sparkles size={16} />
                  View full Intel Feed
                </button>
              </div>
            ) : (
              <p className="text-[#5F6368] py-4">No live updates available at the moment.</p>
            )}
          </div>

          {/* 5. QUICK ACTIONS */}
          <div>
            <h2 className="text-xl font-medium text-[#202124] mb-4">Quick Actions</h2>
            <div className="grid grid-cols-2 gap-4">
              <button 
                onClick={() => navigate('/networker')}
                className="bg-white p-6 rounded-3xl border border-[#DADCE0] shadow-sm hover:shadow-md hover:border-[#0066A1]/30 transition-all flex flex-col items-center justify-center gap-3 group"
              >
                <div className="w-14 h-14 bg-[#E6F0F6] rounded-2xl flex items-center justify-center group-hover:scale-110 transition-transform">
                  <Camera className="text-[#0066A1]" size={28} />
                </div>
                <span className="font-medium text-[#202124]">Scan Lead</span>
              </button>
              
              <button 
                onClick={() => navigate('/pulse')}
                className="bg-white p-6 rounded-3xl border border-[#DADCE0] shadow-sm hover:shadow-md hover:border-[#0066A1]/30 transition-all flex flex-col items-center justify-center gap-3 group"
              >
                <div className="w-14 h-14 bg-[#E6F0F6] rounded-2xl flex items-center justify-center group-hover:scale-110 transition-transform">
                  <Mic className="text-[#0066A1]" size={28} />
                </div>
                <span className="font-medium text-[#202124]">Ask Atos Intel</span>
              </button>

              <button 
                onClick={() => navigate('/networker')}
                className="bg-white p-6 rounded-3xl border border-[#DADCE0] shadow-sm hover:shadow-md hover:border-[#0066A1]/30 transition-all flex flex-col items-center justify-center gap-3 group"
              >
                <div className="w-14 h-14 bg-[#E6F0F6] rounded-2xl flex items-center justify-center group-hover:scale-110 transition-transform">
                  <Mail className="text-[#0066A1]" size={28} />
                </div>
                <span className="font-medium text-[#202124]">Draft Follow-up</span>
              </button>

              <button 
                onClick={() => navigate('/gallery')}
                className="bg-white p-6 rounded-3xl border border-[#DADCE0] shadow-sm hover:shadow-md hover:border-[#0066A1]/30 transition-all flex flex-col items-center justify-center gap-3 group"
              >
                <div className="w-14 h-14 bg-[#E6F0F6] rounded-2xl flex items-center justify-center group-hover:scale-110 transition-transform">
                  <ImageIcon className="text-[#0066A1]" size={28} />
                </div>
                <span className="font-medium text-[#202124]">Team Photos</span>
              </button>
            </div>
          </div>
        </div>

        <div className="space-y-8">
          {/* 3. TEAM COORDINATION */}
          <div className="bg-white rounded-3xl p-6 border border-[#DADCE0] shadow-sm flex flex-col h-[400px]">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-xl font-medium text-[#202124] flex items-center gap-2">
                <MapPin className="text-[#0066A1]" size={24} />
                Where is Everyone?
              </h2>
              <button 
                onClick={() => navigate('/radar')}
                className="text-sm text-[#0066A1] font-medium hover:underline flex items-center"
              >
                Full Map <ChevronRight size={16} />
              </button>
            </div>
            
            <div className="flex-1 rounded-2xl overflow-hidden border border-[#DADCE0] relative mb-4">
              {!isLoaded || !apiKey ? (
                <div className="absolute inset-0 bg-[#F8F9FA] flex items-center justify-center">
                  <MapPin className="text-[#DADCE0]" size={48} />
                </div>
              ) : (
                <GoogleMap
                  mapContainerStyle={mapContainerStyle}
                   center={mapCenter}
                  zoom={16}
                  onLoad={onLoad}
                  onUnmount={onUnmount}
                  options={{
                    disableDefaultUI: true,
                    styles: [{ featureType: "poi.business", stylers: [{ visibility: "off" }] }]
                  }}
                >
                  <Marker
                     position={boothPosition}
                    icon={{
                      path: 'M 125,5 155,90 245,90 175,145 200,230 125,180 50,230 75,145 5,90 95,90 z',
                      fillColor: '#FFD700',
                      fillOpacity: 1,
                      strokeColor: '#B8860B',
                      strokeWeight: 1,
                      scale: 0.1,
                      anchor: new google.maps.Point(125, 125)
                    }}
                  />
                  {teamPins.map(pin => (
                    <Marker
                      key={pin.id}
                      position={{ lat: pin.lat, lng: pin.lng }}
                      icon={{
                        path: google.maps.SymbolPath.CIRCLE,
                        fillColor: '#0066A1',
                        fillOpacity: 1,
                        strokeColor: '#FFFFFF',
                        strokeWeight: 2,
                        scale: 8,
                      }}
                    />
                  ))}
                </GoogleMap>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button 
                 onClick={() => handleQuickCheckIn(`${siteConfig.partner} Booth`, boothPosition.lat, boothPosition.lng)}
                disabled={isCheckingIn}
                className="bg-[#E6F0F6] text-[#0066A1] py-2 px-3 rounded-xl text-sm font-medium hover:bg-[#D3E3F1] transition-colors truncate"
              >
                 {`I'm at ${siteConfig.partner} Booth`}
              </button>
              <button 
                onClick={() => handleQuickCheckIn(`${siteConfig.location} Event Center`, boothPosition.lat, boothPosition.lng)}
                disabled={isCheckingIn}
                className="bg-[#E6F0F6] text-[#0066A1] py-2 px-3 rounded-xl text-sm font-medium hover:bg-[#D3E3F1] transition-colors truncate"
              >
                {`I'm at ${siteConfig.location} Event Center`}
              </button>
            </div>
          </div>

          {/* 4. DAILY MISSION */}
          <div className="bg-white rounded-3xl p-6 border border-[#DADCE0] shadow-sm">
            <h2 className="text-xl font-medium text-[#202124] mb-4 flex items-center gap-2">
              <Target className="text-[#0066A1]" size={24} />
              Daily Mission
            </h2>
            
            <div className="space-y-3">
              {uncompletedTiles.length > 0 ? (
                uncompletedTiles.map(tile => (
                  <button
                    key={tile.id}
                    onClick={() => navigate('/bingo')}
                    className="w-full text-left p-4 rounded-2xl bg-[#F8F9FA] border border-[#DADCE0] hover:border-[#0066A1]/30 hover:shadow-sm transition-all group flex items-center justify-between"
                  >
                    <span className="text-sm font-medium text-[#202124] group-hover:text-[#0066A1] transition-colors">
                      {tile.challenge}
                    </span>
                    <Camera size={16} className="text-[#5F6368] group-hover:text-[#0066A1]" />
                  </button>
                ))
              ) : (
                <div className="text-center py-6 bg-[#F8F9FA] rounded-2xl border border-[#DADCE0]">
                  <Trophy className="mx-auto text-[#0066A1] mb-2" size={32} />
                  <p className="text-[#202124] font-medium">All caught up!</p>
                  <p className="text-sm text-[#5F6368]">Great job on your missions.</p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
