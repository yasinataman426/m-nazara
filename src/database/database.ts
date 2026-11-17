import type { User, UserRole, DebaterStatus, Motion, RoomState, DebateResult } from '../types';
import { supabase } from './supabaseClient';



// --- Database Schema Mapping Helpers ---

export function mapAuthUserToUser(authUser: any, dbProfile?: any): User {
  return {
    id: authUser.id,
    username: dbProfile?.username || authUser.user_metadata?.username || '',
    fullName: dbProfile?.full_name || authUser.user_metadata?.fullName || '',
    phoneNumber: dbProfile?.phone_number || authUser.user_metadata?.phoneNumber || '',
    email: dbProfile?.email || authUser.email || '',
    password: '', // Hidden for security
    city: dbProfile?.city || authUser.user_metadata?.city || '',
    age: Number(dbProfile?.age || authUser.user_metadata?.age || 0),
    school: dbProfile?.school || authUser.user_metadata?.school || '',
    role: (dbProfile?.role as UserRole) || (authUser.user_metadata?.role as UserRole) || 'debater',
    status: (dbProfile?.status as DebaterStatus) || (authUser.user_metadata?.status as DebaterStatus) || null,
    createdAt: dbProfile?.created_at || authUser.created_at,
    isVerified: dbProfile?.is_verified ?? authUser.user_metadata?.isVerified ?? false,
    avatarUrl: dbProfile?.avatar_url || authUser.user_metadata?.avatarUrl || ''
  };
}

function mapToMotion(dbMotion: any): Motion {
  return {
    id: dbMotion.id,
    text: dbMotion.text,
    category: dbMotion.category,
    infoSlide: dbMotion.info_slide
  };
}

function mapToDbMotion(motion: Motion): any {
  return {
    id: motion.id,
    text: motion.text,
    category: motion.category,
    info_slide: motion.infoSlide
  };
}

export function mapToRoomState(dbRoom: any): RoomState {
  return {
    roomId: dbRoom.room_id,
    roomName: dbRoom.room_name,
    status: dbRoom.status,
    motion: dbRoom.motion,
    isMotionReleased: dbRoom.is_motion_released,
    areSpectatorVotesReleased: dbRoom.are_spectator_votes_released,
    prepStartedAt: dbRoom.prep_started_at ? Number(dbRoom.prep_started_at) : null,
    activeSpeaker: dbRoom.active_speaker,
    timer: dbRoom.timer,
    activePoi: dbRoom.active_poi,
    spectatorVotes: dbRoom.spectator_votes || [],
    result: dbRoom.result,
    participants: dbRoom.participants || {},
    matchMode: dbRoom.timer?.matchMode || 'online'
  };
}

function mapToDbRoom(room: RoomState): any {
  return {
    room_id: room.roomId,
    room_name: room.roomName,
    status: room.status,
    motion: room.motion,
    is_motion_released: room.isMotionReleased,
    are_spectator_votes_released: room.areSpectatorVotesReleased,
    prep_started_at: room.prepStartedAt,
    active_speaker: room.activeSpeaker,
    timer: {
      ...room.timer,
      matchMode: room.matchMode || 'online'
    },
    active_poi: room.activePoi,
    spectator_votes: room.spectatorVotes,
    result: room.result,
    participants: room.participants
  };
}

// --- Database Operations Wrapper ---

export class Database {
  // Fetch user profile directly from public.users table
  static async fetchUserProfile(userId: string): Promise<any | null> {
    const { data, error } = await supabase
      .from('users')
      .select('*')
      .eq('id', userId)
      .maybeSingle();

    if (error) {
      console.error('Error fetching user profile from public.users:', error);
      return null;
    }
    return data;
  }

  // Get all registered users from public.users (with optional range pagination, LIFO order)
  static async getUsers(from?: number, to?: number): Promise<{ users: User[]; total: number }> {
    let query = supabase.from('users').select('*', { count: 'exact' }).order('created_at', { ascending: false });

    if (from !== undefined && to !== undefined) {
      query = query.range(from, to);
    }

    const { data, error, count } = await query;

    if (error || !data) {
      console.error('Error fetching users:', error);
      return { users: [], total: 0 };
    }

    return {
      users: data.map((u: any) => ({
        id: u.id,
        email: u.email,
        username: u.username,
        fullName: u.full_name,
        phoneNumber: u.phone_number,
        password: '',
        city: u.city,
        age: u.age,
        school: u.school,
        role: u.role as UserRole,
        status: u.status as DebaterStatus,
        createdAt: u.created_at,
        isVerified: u.is_verified || false,
        avatarUrl: u.avatar_url || ''
      })), total: count || 0
    };
  }

  // Register a new user
  static async register(
    username: string,
    fullName: string,
    phoneNumber: string,
    email: string,
    password: string,
    city: string,
    age: number,
    school: string,
    role: UserRole,
    status: DebaterStatus
  ): Promise<{ success: boolean; message: string; code?: string; user?: User }> {
    try {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: {
            username,
            fullName,
            phoneNumber,
            city,
            age,
            school,
            role,
            status: role === 'debater' ? status : null,
          }
        }
      });

      if (error) {
        if (error.status === 422 || error.message.includes('already registered')) {
          return { success: false, code: 'auth/email-already-in-use', message: 'Bu e-posta adresi zaten kullanımda, lütfen giriş yapmayı deneyin.' };
        }
        return { success: false, code: error.name, message: 'Kayıt sırasında bir hata oluştu: ' + error.message };
      }

      if (data.user) {
        // Even if session is null (due to Supabase's default email confirmation rule),
        // our database trigger might have auto-confirmed the user! 
        // Let's try to explicitly sign in to get a session.
        if (!data.session) {
           const loginRes = await supabase.auth.signInWithPassword({ email, password });
           if (loginRes.data?.session) {
               const dbProfile = await Database.fetchUserProfile(loginRes.data.user.id);
               return { success: true, message: 'Kayıt başarılı ve otomatik giriş yapıldı.', user: mapAuthUserToUser(loginRes.data.user, dbProfile) };
           }
           
           // If it still fails, fallback to the manual confirmation message
           if (loginRes.error?.message.includes('Email not confirmed')) {
               return { success: true, message: 'Kayıt başarılı. Giriş yapabilmek için lütfen e-postanıza gönderilen onay bağlantısına tıklayın.', user: undefined };
           }
        }
        
        // Trigger inserts data to public.users automatically
        return { success: true, message: 'Kayıt başarılı.', user: mapAuthUserToUser(data.user) };
      }
      return { success: false, message: 'Bilinmeyen bir hata oluştu.' };
    } catch (err: any) {
      return { success: false, message: 'Kayıt hatası: ' + err.message };
    }
  }

  // Login a user
  static async login(email: string, password?: string): Promise<{ success: boolean; message: string; code?: string; user?: User }> {
    try {
      if (!password) {
        return { success: false, message: 'Şifre gereklidir.' };
      }
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password
      });

      if (error) {
        if (error.message.includes('Email not confirmed')) {
           return { success: false, code: 'auth/email-not-confirmed', message: 'E-posta adresiniz henüz onaylanmamış. Lütfen e-postanızı onaylayın veya test ortamındaysanız Supabase ayarlarından (Authentication -> Providers -> Email) "Confirm Email" seçeneğini kapatın.' };
        }
        if (error.message.includes('Invalid login credentials')) {
          return { success: false, code: 'auth/wrong-password', message: 'Girdiğiniz şifre veya e-posta hatalı (veya e-posta adresiniz onaylanmamış olabilir), lütfen tekrar deneyin.' };
        }
        return { success: false, message: 'Veritabanı hatası: ' + error.message };
      }

      if (data.user) {
        const dbProfile = await Database.fetchUserProfile(data.user.id);
        return { success: true, message: 'Giriş başarılı.', user: mapAuthUserToUser(data.user, dbProfile) };
      }
      return { success: false, message: 'Bilinmeyen bir hata.' };
    } catch (err: any) {
      return { success: false, message: 'Giriş hatası: ' + err.message };
    }
  }

  // Get current logged in user (Handled by AuthContext, this is a placeholder)
  static getCurrentUser(): User | null {
    return null;
  }

  // Logout current user
  static async logout(): Promise<void> {
    await supabase.auth.signOut();
  }

  private static cachedMotions: Motion[] | null = null;

  // Get all motions (with in-memory cache)
  static async getMotions(forceRefresh = false): Promise<Motion[]> {
    if (!forceRefresh && this.cachedMotions && this.cachedMotions.length > 0) {
      return this.cachedMotions;
    }

    const { data, error } = await supabase
      .from('motions')
      .select('*');

    if (error || !data) {
      console.error('Error fetching motions:', error);
      return this.cachedMotions || [];
    }
    this.cachedMotions = data.map(mapToMotion);
    return this.cachedMotions;
  }

  // Add a motion to archive
  static async addMotion(text: string, category: string, infoSlide?: string): Promise<{ success: boolean; message: string; motion?: Motion }> {
    try {
      const { data: existing } = await supabase
        .from('motions')
        .select('id')
        .eq('text', text)
        .maybeSingle();

      if (existing) {
        return { success: false, message: 'Bu münazara konusu zaten arşivde mevcut.' };
      }

      const newMotion: Motion = {
        id: 'm_' + Math.random().toString(36).substring(2, 9),
        text,
        category,
        infoSlide
      };

      const { error } = await supabase
        .from('motions')
        .insert([mapToDbMotion(newMotion)]);

      if (error) {
        return { success: false, message: 'Konu arşive eklenirken hata oluştu: ' + error.message };
      }

      this.cachedMotions = null; // Invalidate cache
      return { success: true, message: 'Konu başarıyla arşive eklendi.', motion: newMotion };
    } catch (err: any) {
      return { success: false, message: 'Konu ekleme hatası: ' + err.message };
    }
  }

  // Get all active rooms (LIFO order)
  static async getRooms(): Promise<RoomState[]> {
    const { data, error } = await supabase
      .from('rooms')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(150);

    if (error) {
      console.warn('Error fetching rooms sorted by created_at, using fallback query:', error.message);
      const { data: fallbackData, error: fallbackError } = await supabase
        .from('rooms')
        .select('*');

      if (fallbackError || !fallbackData) {
        console.error('Fallback error fetching rooms:', fallbackError);
        return [];
      }
      return fallbackData.map(mapToRoomState);
    }
    return data ? data.map(mapToRoomState) : [];
  }

  // Get completed rooms
  static async getCompletedRooms(from?: number, to?: number): Promise<{ rooms: RoomState[]; total: number }> {
    let query = supabase
      .from('rooms')
      .select('*', { count: 'exact' })
      .eq('status', 'finished')
      .order('result->>submittedAt', { ascending: false });

    if (from !== undefined && to !== undefined) {
      query = query.range(from, to);
    }

    const { data, error, count } = await query;
    if (error || !data) {
      console.error('Error fetching completed rooms:', error);
      return { rooms: [], total: 0 };
    }
    return { rooms: data.map(mapToRoomState), total: count || 0 };
  }

  // Get all completed rooms for a specific user
  static async getAllUserCompletedRooms(userId: string): Promise<RoomState[]> {
    const { data, error } = await supabase
      .from('rooms')
      .select('*')
      .eq('status', 'finished')
      .filter('participants', 'has_key', userId);

    if (error || !data) {
      console.error('Error fetching all user completed rooms:', error);
      return [];
    }
    return data.map(mapToRoomState);
  }

  // Get user matches with pagination and LIFO sorting
  static async getUserMatches(
    userId: string,
    role: 'debater' | 'jury',
    from: number,
    to: number
  ): Promise<{ rooms: RoomState[]; total: number }> {
    const { data, error, count } = await supabase
      .from('rooms')
      .select('*', { count: 'exact' })
      .eq('status', 'finished')
      .eq(`participants->${userId}->>role`, role)
      .order('result->>submittedAt', { ascending: false })
      .range(from, to);

    if (error || !data) {
      console.error('Error fetching user matches:', error);
      return { rooms: [], total: 0 };
    }
    return { rooms: data.map(mapToRoomState), total: count || 0 };
  }

  // Get database counts for admin stats
  static async getAdminStats(): Promise<{ totalUsers: number; totalMatches: number; activeRooms: number }> {
    const [usersCount, matchesCount, activeRoomsCount] = await Promise.all([
      supabase.rpc('get_users', {}, { count: 'exact', head: true }).select('id'),
      supabase.from('rooms').select('room_id', { count: 'exact', head: true }).eq('status', 'finished'),
      supabase.from('rooms').select('room_id', { count: 'exact', head: true }).neq('status', 'finished')
    ]);

    return {
      totalUsers: usersCount.count || 0,
      totalMatches: matchesCount.count || 0,
      activeRooms: activeRoomsCount.count || 0
    };
  }

  // Create a new debate room
  static async createRoom(
    roomName: string,
    motionId: string,
    customMotionText?: string,
    matchMode: 'physical' | 'online' = 'online',
    customMotionInfoSlide?: string
  ): Promise<{ success: boolean; message: string; room?: RoomState }> {
    try {
      const { data: existing } = await supabase
        .from('rooms')
        .select('room_id')
        .eq('room_name', roomName)
        .neq('status', 'finished')
        .maybeSingle();

      if (existing) {
        return { success: false, message: 'Bu isimde aktif bir oda zaten var.' };
      }

      let motion: Motion | null = null;
      if (motionId === 'custom' && customMotionText) {
        motion = {
          id: 'm_custom_' + Math.random().toString(36).substring(2, 9),
          text: customMotionText,
          category: 'Özel Konu',
          infoSlide: customMotionInfoSlide
        };
      } else {
        const { data: dbMotion } = await supabase
          .from('motions')
          .select('*')
          .eq('id', motionId)
          .maybeSingle();
        motion = dbMotion ? mapToMotion(dbMotion) : null;
      }

      const newRoom: RoomState = {
        roomId: 'r_' + Math.random().toString(36).substring(2, 9),
        roomName,
        status: 'lobby',
        motion,
        isMotionReleased: false,
        areSpectatorVotesReleased: false,
        prepStartedAt: null,
        activeSpeaker: null,
        timer: { status: 'idle', elapsedSeconds: 0, startedAt: null, pausedAt: null },
        activePoi: null,
        spectatorVotes: [],
        result: null,
        participants: {},
        matchMode
      };

      const { error } = await supabase
        .from('rooms')
        .insert([mapToDbRoom(newRoom)]);

      if (error) {
        return { success: false, message: 'Oda oluşturulurken hata oluştu: ' + error.message };
      }

      return { success: true, message: 'Münazara odası başarıyla oluşturuldu.', room: newRoom };
    } catch (err: any) {
      return { success: false, message: 'Oda oluşturma hatası: ' + err.message };
    }
  }

  // Delete/close a room
  static async deleteRoom(roomId: string): Promise<{ success: boolean; message: string }> {
    try {
      const { data, error } = await supabase
        .from('rooms')
        .delete()
        .eq('room_id', roomId)
        .select();

      if (error) {
        return { success: false, message: 'Oda kapatılırken hata oluştu: ' + error.message };
      }
      
      if (!data || data.length === 0) {
        return { success: false, message: 'Oda silinemedi. Veritabanı güvenlik kuralları (RLS) silme işlemini engelliyor olabilir.' };
      }

      return { success: true, message: 'Oda başarıyla kapatıldı.' };
    } catch (err: any) {
      return { success: false, message: 'Oda silme hatası: ' + err.message };
    }
  }

  // Join a room (add participant)
  static async joinRoom(roomId: string, user: User): Promise<{ success: boolean; message: string; room?: RoomState }> {
    return this.updateRoom(roomId, (room) => {
      if (!room.participants[user.id]) {
        room.participants[user.id] = {
          id: user.id,
          username: user.username,
          role: user.role,
          status: user.status,
          isMuted: false,
          joinedAt: Date.now()
        };
      }
    });
  }

  // Leave a room (remove participant)
  static async leaveRoom(roomId: string, userId: string): Promise<{ success: boolean; message: string; room?: RoomState }> {
    return this.updateRoom(roomId, (room) => {
      if (room.participants[userId]) {
        delete room.participants[userId];
      }
    });
  }

  // Update a room dynamically (supports passing knownRoomState to save 1 network roundtrip)
  static async updateRoom(
    roomId: string, 
    updateFn: (room: RoomState) => void,
    knownRoomState?: RoomState
  ): Promise<{ success: boolean; message: string; room?: RoomState }> {
    try {
      let room: RoomState;

      if (knownRoomState && knownRoomState.roomId === roomId) {
        // Optimization: deep clone known in-memory state to avoid network fetch
        room = JSON.parse(JSON.stringify(knownRoomState));
      } else {
        const { data: dbRoom, error: fetchError } = await supabase
          .from('rooms')
          .select('*')
          .eq('room_id', roomId)
          .maybeSingle();

        if (fetchError || !dbRoom) {
          return { success: false, message: 'Oda bulunamadı.' };
        }

        room = mapToRoomState(dbRoom);
      }

      updateFn(room);

      const dbPayload = mapToDbRoom(room);
      const { error: updateError } = await supabase
        .from('rooms')
        .update(dbPayload)
        .eq('room_id', roomId);

      if (updateError) {
        return { success: false, message: 'Oda güncellenemedi: ' + updateError.message };
      }

      return { success: true, message: 'Oda başarıyla güncellendi.', room };
    } catch (err: any) {
      return { success: false, message: 'Oda güncelleme hatası: ' + err.message };
    }
  }

  // Update debate result and set status to finished
  static async updateDebateResult(
    roomId: string,
    result: DebateResult,
    releaseVotes: boolean
  ): Promise<{ success: boolean; message: string; room?: RoomState }> {
    return this.updateRoom(roomId, (r) => {
      r.result = result;
      r.areSpectatorVotesReleased = releaseVotes;
      r.status = 'finished';
    });
  }

  // Update a user's role via RPC
  static async updateUserRole(userId: string, newRole: UserRole): Promise<{ success: boolean; message: string; user?: User }> {
    try {
      let newStatus: string | null = null;
      if (newRole === 'debater') {
        newStatus = 'open'; // default status for debaters
      }

      const { error } = await supabase.rpc('set_user_role', {
        target_user_id: userId,
        new_role: newRole,
        new_status: newStatus
      });

      if (error) {
        return { success: false, message: 'Kullanıcı rolü güncellenirken hata oluştu: ' + error.message };
      }

      return { success: true, message: 'Kullanıcı rolü başarıyla güncellendi.' };
    } catch (err: any) {
      return { success: false, message: 'Rol güncelleme hatası: ' + err.message };
    }
  }

  // Update a user's profile metadata
  static async updateUserProfile(
    userId: string,
    profileData: {
      fullName: string;
      phoneNumber: string;
      city: string;
      school: string;
      age: number;
      password?: string;
      avatarUrl?: string;
      isVerified?: boolean;
    }
  ): Promise<{ success: boolean; message: string; user?: User }> {
    try {
      const authUpdate: any = {
        data: {
          fullName: profileData.fullName,
          phoneNumber: profileData.phoneNumber,
          city: profileData.city,
          school: profileData.school,
          age: profileData.age,
        }
      };

      if (profileData.password) {
        authUpdate.password = profileData.password;
      }

      if (profileData.avatarUrl !== undefined) {
        authUpdate.data.avatarUrl = profileData.avatarUrl;
      }
      if (profileData.isVerified !== undefined) {
        authUpdate.data.isVerified = profileData.isVerified;
      }

      const { data, error } = await supabase.auth.updateUser(authUpdate);

      if (error) {
        return { success: false, message: 'Profil güncellenirken veritabanı hatası oluştu: ' + error.message };
      }

      // Update the public.users table as well to keep it in sync
      const publicUpdate: any = {
        full_name: profileData.fullName,
        phone_number: profileData.phoneNumber,
        city: profileData.city,
        school: profileData.school,
        age: profileData.age
      };

      if (profileData.avatarUrl !== undefined) {
        publicUpdate.avatar_url = profileData.avatarUrl;
      }
      if (profileData.isVerified !== undefined) {
        publicUpdate.is_verified = profileData.isVerified;
      }

      await supabase.from('users').update(publicUpdate).eq('id', userId);

      const dbProfile = await Database.fetchUserProfile(userId);
      return { success: true, message: 'Profil başarıyla güncellendi.', user: data.user ? mapAuthUserToUser(data.user, dbProfile) : undefined };
    } catch (err: any) {
      return { success: false, message: 'Profil güncelleme hatası: ' + err.message };
    }
  }
}
