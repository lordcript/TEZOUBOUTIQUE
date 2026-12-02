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
            'visitor_id' => substr((string) $visitorId, 0, 80),
            'path' => substr((string) $request->input('path', '/'), 0, 120),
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

        $isPg = DB::connection()->getDriverName() === 'pgsql';
        $dayExpr = $isPg ? "TO_CHAR(visited_at, 'YYYY-MM-DD')" : "DATE(visited_at)";
        $weekExpr = $isPg ? "TO_CHAR(visited_at, 'IYYY-\"S\"IW')" : "strftime('%Y-S%W', visited_at)";
        $monthExpr = $isPg ? "TO_CHAR(visited_at, 'YYYY-MM')" : "strftime('%Y-%m', visited_at)";
        $yearExpr = $isPg ? "TO_CHAR(visited_at, 'YYYY')" : "strftime('%Y', visited_at)";

        $daily = DB::table('visitor_logs')
            ->selectRaw("{$dayExpr} AS label, COUNT(*) AS visits, COUNT(DISTINCT visitor_id) AS \"uniqueVisitors\"")
            ->where('visited_at', '>=', now()->subDays(13)->startOfDay())
            ->groupByRaw($dayExpr)
            ->orderBy('label')
            ->get();

        $weekly = DB::table('visitor_logs')
            ->selectRaw("{$weekExpr} AS label, COUNT(*) AS visits, COUNT(DISTINCT visitor_id) AS \"uniqueVisitors\"")
            ->where('visited_at', '>=', now()->subWeeks(8))
            ->groupByRaw($weekExpr)
            ->orderBy('label')
            ->get();

        $monthly = DB::table('visitor_logs')
            ->selectRaw("{$monthExpr} AS label, COUNT(*) AS visits, COUNT(DISTINCT visitor_id) AS \"uniqueVisitors\"")
            ->where('visited_at', '>=', now()->subMonths(11)->startOfMonth())
            ->groupByRaw($monthExpr)
            ->orderBy('label')
            ->get();

        $yearly = DB::table('visitor_logs')
            ->selectRaw("{$yearExpr} AS label, COUNT(*) AS visits, COUNT(DISTINCT visitor_id) AS \"uniqueVisitors\"")
            ->groupByRaw($yearExpr)
            ->orderBy('label')
            ->get();

        return response()->json([
            'summary' => compact('today', 'thisWeek', 'thisMonth', 'thisYear', 'total'),
            'daily' => $daily,
            'weekly' => $weekly,
            'monthly' => $monthly,
            'yearly' => $yearly,
        ]);
    }

    public function activeClients(): JsonResponse
    {
        $activeOnline = DB::table('users')
            ->where('role', 'client')
            ->where('last_seen_at', '>=', now()->subMinutes(5))
            ->orderByDesc('last_seen_at')
            ->get(['id', 'name', 'email', 'last_seen_at']);

        $registeredClients = DB::table('users')
            ->where('role', 'client')
            ->orderByDesc('id')
            ->get(['id', 'name', 'email', 'last_seen_at', 'created_at']);

        return response()->json([
            'activeOnline' => $activeOnline,
            'registeredClients' => $registeredClients,
        ]);
    }
}
