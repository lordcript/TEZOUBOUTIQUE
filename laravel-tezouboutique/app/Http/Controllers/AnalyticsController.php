<?php

namespace App\Http\Controllers;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class AnalyticsController extends Controller
{
    public function recordVisit(Request $request): JsonResponse
    {
        $visitorId = $request->input('visitorId', (string) str()->uuid());
        DB::table('visitor_logs')->insert([
            'visitor_id' => $visitorId,
            'path' => $request->input('path', '/'),
            'user_agent' => substr((string) $request->userAgent(), 0, 200),
            'visited_at' => now(),
        ]);

        return response()->json(['ok' => true, 'visitorId' => $visitorId], 201);
    }

    public function summary(): JsonResponse
    {
        $today = DB::table('visitor_logs')->whereDate('visited_at', today())->count();
        $thisWeek = DB::table('visitor_logs')->where('visited_at', '>=', now()->subDays(6)->startOfDay())->count();
        $thisMonth = DB::table('visitor_logs')->whereYear('visited_at', now()->year)->whereMonth('visited_at', now()->month)->count();
        $thisYear = DB::table('visitor_logs')->whereYear('visited_at', now()->year)->count();
        $total = DB::table('visitor_logs')->count();

        return response()->json([
            'summary' => compact('today', 'thisWeek', 'thisMonth', 'thisYear', 'total'),
        ]);
    }

    public function activeClients(): JsonResponse
    {
        $registeredClients = DB::table('users')
            ->where('role', 'client')
            ->orderByDesc('id')
            ->get(['id', 'name', 'email', 'last_seen_at', 'created_at']);

        return response()->json(['registeredClients' => $registeredClients]);
    }
}
