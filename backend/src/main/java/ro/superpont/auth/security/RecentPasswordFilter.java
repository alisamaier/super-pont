package ro.superpont.auth.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ProblemDetail;
import org.springframework.security.authentication.RememberMeAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;
import tools.jackson.databind.json.JsonMapper;

/** Remembered sessions may predict, but cannot change passwords or perform administrative writes. */
public final class RecentPasswordFilter extends OncePerRequestFilter {
    private final JsonMapper json;
    public RecentPasswordFilter(JsonMapper json) { this.json = json; }
    @Override protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String method = request.getMethod();
        String path = request.getServletPath();
        boolean write = !method.equals("GET") && !method.equals("HEAD") && !method.equals("OPTIONS");
        boolean sensitive = path.equals("/api/users/me/password") || path.startsWith("/api/admin/")
                || path.matches("/api/(countries|competitions|teams|seasons|phases|rounds|matches)(/.*)?") && !path.endsWith("/prediction");
        if (write && sensitive && SecurityContextHolder.getContext().getAuthentication() instanceof RememberMeAuthenticationToken) {
            var problem = ProblemDetail.forStatusAndDetail(HttpStatus.FORBIDDEN, "Password authentication required");
            problem.setProperty("code", "PASSWORD_REAUTHENTICATION_REQUIRED");
            response.setStatus(403);
            response.setHeader("Cache-Control", "no-store");
            response.setContentType(MediaType.APPLICATION_PROBLEM_JSON_VALUE);
            json.writeValue(response.getOutputStream(), problem);
            return;
        }
        chain.doFilter(request, response);
    }
}
