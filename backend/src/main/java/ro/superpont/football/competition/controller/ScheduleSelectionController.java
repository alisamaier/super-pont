package ro.superpont.football.competition.controller;

import java.util.UUID;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import ro.superpont.football.competition.dto.ScheduleSelection;
import ro.superpont.football.competition.service.ScheduleSelectionService;

@RestController
@RequestMapping("/api/competitions")
public class ScheduleSelectionController {
    private final ScheduleSelectionService service;

    public ScheduleSelectionController(ScheduleSelectionService service) {
        this.service = service;
    }

    @GetMapping("/{id}/schedule-selection")
    public ResponseEntity<ScheduleSelection> selection(@PathVariable UUID id) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(service.select(id));
    }
}
